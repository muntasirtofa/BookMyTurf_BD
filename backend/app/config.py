"""Settings, read from environment variables (or a local .env file)."""
import os
from dataclasses import dataclass
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


def load_env_file(path: Path = ENV_FILE) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        key = key.strip()
        if sep and key and not key.startswith("#"):
            os.environ.setdefault(key, value.strip().strip("'\""))


def _public_url() -> str:
    url = os.environ.get("PUBLIC_URL")
    if url and os.environ.get("VERCEL") and "//localhost" in url:   # copied over from a local .env file
        url = None
    if not url and os.environ.get("VERCEL_PROJECT_PRODUCTION_URL"):
        url = "https://" + os.environ["VERCEL_PROJECT_PRODUCTION_URL"]
    return (url or "http://localhost:5173").rstrip("/")


@dataclass
class Settings:
    database_url: str
    public_url: str
    store_id: str
    store_password: str
    sandbox: bool
    smtp_user: str
    smtp_password: str
    on_vercel: bool
    sweep_seconds: float

    @property
    def secure_cookies(self) -> bool:
        return self.on_vercel or self.public_url.startswith("https://")

    @property
    def gateway_enabled(self) -> bool:
        return bool(self.store_id and self.store_password)

    @property
    def email_enabled(self) -> bool:
        return bool(self.smtp_user and self.smtp_password)


def load_settings() -> Settings:
    load_env_file()
    env = os.environ.get
    return Settings(
        database_url=env("DATABASE_URL", ""),
        public_url=_public_url(),
        store_id=env("SSLCOMMERZ_STORE_ID", ""),
        store_password=env("SSLCOMMERZ_STORE_PASSWORD", ""),
        sandbox=env("SSLCOMMERZ_SANDBOX", "true").lower() != "false",
        smtp_user=env("SMTP_USER", ""),
        smtp_password=env("SMTP_PASSWORD", "").replace(" ", ""),
        on_vercel=bool(env("VERCEL")),
        sweep_seconds=float(env("SWEEP_SECONDS", "20")),
    )


settings = load_settings()
