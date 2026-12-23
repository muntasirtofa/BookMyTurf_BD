import psycopg
import pytest
from conftest import anonymous

import manage


def test_generated_login_works(server, sql, tmp_path):
    (tmp_path / ".env.example").write_text("DATABASE_URL=\nPUBLIC_URL=http://localhost:5173\n")
    env = tmp_path / ".env"
    manage.write_env(env, "DATABASE_URL", "first")
    manage.write_env(env, "DATABASE_URL", r"se\1cond")
    assert env.read_text() == "DATABASE_URL=se\\1cond\nPUBLIC_URL=http://localhost:5173\n"
    sql("create role setup_check")
    sql(f"alter role setup_check with login password '{manage.scram('s3cret-Value_1')}'")
    url = server["admin"].replace("postgres:postgres", "setup_check:{}")
    psycopg.connect(url.format("s3cret-Value_1")).close()


def test_admin_account_and_new_password(server, sql, monkeypatch):
    answers = iter(["Site Admin", "Boss@Test.example"])
    monkeypatch.setattr("builtins.input", lambda *_: next(answers))
    monkeypatch.setattr(manage, "ask_password", lambda: "first password")
    manage.create_admin()
    c = anonymous()
    assert c.ok("POST", "/auth/login", email="boss@test.example", password="first password")["role"] == "admin"
    c.ok("GET", "/admin/users")
    monkeypatch.setattr(manage, "ask_password", lambda: "second password")
    manage.set_password("boss@test.example")
    c.no(401, "GET", "/me")
    c.ok("POST", "/auth/login", email="boss@test.example", password="second password")
    with pytest.raises(SystemExit):
        manage.set_password("nobody@test.example")
