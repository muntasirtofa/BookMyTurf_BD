"""Writes the whole database, structure and rows, to one SQL file."""
from datetime import datetime
from pathlib import Path

from psycopg import sql

from .db import pool

DATABASE = Path(__file__).resolve().parents[2] / "database"
PASSING = {"session", "rate_limit", "password_reset", "email_confirm", "email_queue"}   # logins, codes and counters: no use later
HEAD = """-- Full copy of the BookMyTurf BD database.
-- PRIVATE: holds names, emails and scrambled passwords. Never push or share it.
-- To bring it back, run the whole file once in the SQL editor of a new, empty Supabase project.

set timezone = 'UTC';
"""


def in_order(conn) -> list[str]:
    """Every table, each one after the tables it points to."""
    tables = [r["t"] for r in conn.execute("""select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by c.oid""")]
    needs = {t: set() for t in tables}
    for r in conn.execute("""select c.relname as t, p.relname as p from pg_constraint k join pg_class c on c.oid = k.conrelid
            join pg_class p on p.oid = k.confrelid join pg_namespace n on n.oid = c.relnamespace
            where k.contype = 'f' and n.nspname = 'public' and c.oid <> p.oid"""):
        needs[r["t"]].add(r["p"])
    order: list[str] = []
    while len(order) < len(tables):
        ready = [t for t in tables if t not in order and needs[t] <= set(order)]
        if not ready:
            raise SystemExit("Some tables point at each other, so this copy could not be made.")
        order += ready
    return order


def rows_of(conn, table: str) -> tuple[list[str], int]:
    cols = conn.execute("""select column_name as name, is_identity = 'YES' as auto from information_schema.columns
        where table_schema = 'public' and table_name = %s and is_generated = 'NEVER' order by ordinal_position""", (table,)).fetchall()
    ids = [sql.Identifier(c["name"]) for c in cols]
    rows = conn.execute(sql.SQL("select {} from public.{} order by 1").format(
        sql.SQL(", ").join(sql.SQL("quote_nullable({0}::text) as {0}").format(i) for i in ids), sql.Identifier(table))).fetchall()
    if not rows:
        return [], 0
    values = ",\n".join("  (" + ", ".join(r[c["name"]] for c in cols) + ")" for r in rows)
    out = [f"insert into public.{table} ({sql.SQL(', ').join(ids).as_string(conn)}) overriding system value values\n{values};"]
    out += [f"select setval(pg_get_serial_sequence('public.{table}', '{c['name']}'), (select max({c['name']}) from public.{table}));"
            for c in cols if c["auto"]]   # new rows continue after the last number
    return out + [""], len(rows)


def save() -> None:
    parts, total = [HEAD], 0
    for f in sorted((DATABASE / "migrations").glob("*.sql")):
        parts.append(f"-- {f.name}\n{f.read_text(encoding='utf-8').rstrip()}\n")
    with pool().connection() as conn:
        conn.execute("set transaction isolation level repeatable read, read only")   # one moment in time, and nothing can be changed
        conn.execute("set local timezone = 'UTC'")
        for table in in_order(conn):
            if table not in PASSING:
                lines, n = rows_of(conn, table)
                parts += lines
                total += n
    folder = DATABASE / "backups"
    folder.mkdir(exist_ok=True)
    path = folder / f"bookmyturf-{datetime.now():%Y-%m-%d-%H%M}.sql"
    path.write_text("\n".join(parts), encoding="utf-8", newline="\n")
    print(f"Saved {total} rows in {path}\nThis file is private and git ignores it. Keep a second copy somewhere safe.")
