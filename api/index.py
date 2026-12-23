"""Vercel entry point: serves the FastAPI app for every /api/* request."""
import os
import sys
from pathlib import Path

os.environ.setdefault("VERCEL", "1")   # secure cookies and real visitor addresses, even if this is not passed on
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.main import app  # noqa: E402,F401
