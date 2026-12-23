"""Every error reaches the browser as {"detail": "a sentence people can read"}."""
import logging
from typing import NoReturn

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from psycopg import errors as pg
from psycopg import OperationalError
from psycopg_pool import PoolTimeout

log = logging.getLogger("bookmyturf")

UNIQUE_MESSAGES = {
    "users_email_key": "That email is already registered.",
    "booking_one_live_per_slot": "Sorry, someone just took that slot. Please pick another one.",
    "booking_one_live_per_event": "This event already has a booking.",
    "registration_one_live_per_user": "You have already registered for this tournament.",
    "tournament_turf_day_key": "This turf already has a tournament on that day.",
    "discount_code_key": "That coupon code is already taken.",
    "friendship_pair_key": "You are already friends, or a request is waiting.",
    "friendship_pkey": "You are already friends, or a request is waiting.",
    "turf_review_once_key": "You have already reviewed this turf.",
    "player_review_once_key": "You have already reviewed this player.",
}


def fail(status: int, message: str) -> NoReturn:
    raise HTTPException(status, message)


def _reply(status: int, message: str, **extra) -> JSONResponse:
    return JSONResponse({"detail": message, **extra}, status_code=status, headers={"Cache-Control": "no-store"})


def install(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError):
        fields = {}
        for e in exc.errors():
            name = str(e["loc"][-1]) if e["loc"] else "request"
            fields.setdefault(name, e["msg"].removeprefix("Value error, "))
        name, message = next(iter(fields.items()), ("request", "Invalid request"))
        return _reply(422, f"{name.replace('_', ' ').capitalize()}: {message}", fields=fields)

    @app.exception_handler(pg.UniqueViolation)
    async def duplicate(_: Request, exc: pg.UniqueViolation):
        return _reply(409, UNIQUE_MESSAGES.get(exc.diag.constraint_name or "", "That already exists."))

    @app.exception_handler(pg.IntegrityError)
    async def integrity(_: Request, exc: pg.IntegrityError):
        log.warning("Integrity error: %s", exc.diag.constraint_name)
        return _reply(422, "Some of those details are not valid.")

    @app.exception_handler(pg.DeadlockDetected)
    async def deadlock(_: Request, exc: Exception):
        return _reply(409, "Someone else changed this at the same moment. Please try again.")

    @app.exception_handler(PoolTimeout)
    @app.exception_handler(OperationalError)
    async def unavailable(_: Request, exc: Exception):
        log.error("Database unavailable: %s", type(exc).__name__)
        return _reply(503, "The service is busy. Please try again in a moment.")

    @app.exception_handler(Exception)
    async def unexpected(_: Request, exc: Exception):
        log.exception("Unhandled error", exc_info=exc)
        return _reply(500, "Something went wrong on our side. Please try again.")
