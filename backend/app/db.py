"""Database access. One request = one transaction, committed before the reply is sent."""
import threading
from typing import Annotated, Any, Iterator

from fastapi import Depends
from psycopg import Connection
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings
from .errors import fail

_pool: ConnectionPool | None = None
_lock = threading.Lock()


def pool() -> ConnectionPool:
    global _pool
    with _lock:
        if _pool is None:
            if not settings.database_url:
                fail(503, "The database is not configured yet.")
            _pool = ConnectionPool(
                settings.database_url, min_size=0, max_size=8, max_idle=60, timeout=10, open=True,
                check=ConnectionPool.check_connection,
                # The Supabase transaction pooler does not support prepared statements.
                kwargs={"row_factory": dict_row, "prepare_threshold": None, "connect_timeout": 8},
            )
        return _pool


class DB:
    """Tiny helper so queries read well. Values are always passed as parameters."""

    def __init__(self, conn: Connection):
        self.conn = conn

    def all(self, sql: str, *args: Any) -> list[dict]:
        return self.conn.execute(sql, args or None).fetchall()

    def one(self, sql: str, *args: Any) -> dict | None:
        return self.conn.execute(sql, args or None).fetchone()

    def val(self, sql: str, *args: Any) -> Any:
        row = self.one(sql, *args)
        return next(iter(row.values())) if row else None

    def run(self, sql: str, *args: Any) -> int:
        return self.conn.execute(sql, args or None).rowcount

    def commit(self) -> None:
        self.conn.commit()

    def savepoint(self):
        return self.conn.transaction()


def get_db() -> Iterator[DB]:
    with pool().connection() as conn:   # commits on success, rolls back on any exception
        yield DB(conn)


# scope="function" commits before the response goes out, so a client never sees unsaved data.
Database = Annotated[DB, Depends(get_db, scope="function")]
