"""BookMyTurf BD API."""
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.background import BackgroundTask

from . import errors, mail
from .config import settings
from .db import Database
from .domain import sweep
from .routers import account, admin, analytics, auth, bookings, community, events, owner, payments, players, tournaments, turfs

_docs = not settings.on_vercel
app = FastAPI(title="BookMyTurf BD", openapi_url="/api/openapi.json" if _docs else None,
              docs_url="/api/docs" if _docs else None, redoc_url=None)
errors.install(app)


@app.middleware("http")
async def guard(request: Request, call_next):
    # CSRF: other websites cannot send this header, so they cannot act as a logged-in visitor.
    if (request.method not in ("GET", "HEAD", "OPTIONS")
            and not request.url.path.startswith("/api/payments/callback/")
            and request.headers.get("x-bmt") != "1"):
        return JSONResponse({"detail": "This request did not come from BookMyTurf BD."}, status_code=403)
    response = await call_next(request)
    response.headers.setdefault("Cache-Control", "no-store")
    response.headers["X-Content-Type-Options"] = "nosniff"
    if mail.waiting.is_set():
        response.background = BackgroundTask(mail.deliver)
    return response


@app.get("/api/tick")
def tick(db: Database):
    """For a scheduler: applies the time-based rules and sends reminders when nobody has the site open."""
    sweep(db)
    return {"ok": True}


@app.get("/api/health")
def health(db: Database):
    return {"ok": bool(db.val("select 1")), "payments": "sslcommerz" if settings.gateway_enabled else "demo",
            "email": settings.email_enabled}


for module in (auth, account, turfs, bookings, events, tournaments, payments, community, players, owner, admin, analytics):
    app.include_router(module.router, prefix="/api")
