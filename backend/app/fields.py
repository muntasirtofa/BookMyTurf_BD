"""Reusable validated input types."""
import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _email(v: str) -> str:
    v = v.strip().lower()
    if len(v) > 150 or not re.fullmatch(r"[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}", v):
        raise ValueError("Enter a valid email address.")
    return v


def _phone(v: str) -> str:
    v = re.sub(r"[\s()-]", "", v)
    v = re.sub(r"^(\+?88)(?=01)", "", v)
    if not re.fullmatch(r"01[0-9]{9}", v):
        raise ValueError("Enter an 11-digit number starting with 01.")
    return v


def _one_line(v):
    return " ".join(v.split()) if isinstance(v, str) else v


def _clean(v: str) -> str:
    if "\x00" in v:
        raise ValueError("Contains characters that are not allowed.")
    return v


def _image(v: str | None) -> str | None:
    if not v:
        return None
    if len(v) > 1000 or not re.fullmatch(r"(https://[^\s\"'<>\\]+|/img/[\w.-]+)", v):
        raise ValueError("Use a link that starts with https://")
    return v


Email = Annotated[str, AfterValidator(_email)]
Phone = Annotated[str, AfterValidator(_phone)]
Password = Annotated[str, StringConstraints(strip_whitespace=False, min_length=8, max_length=128)]
ImageUrl = Annotated[str | None, AfterValidator(_image)]


def line(low: int, high: int):
    """Single-line text: line breaks become spaces, which also keeps email headers safe."""
    return Annotated[str, BeforeValidator(_one_line), AfterValidator(_clean), Field(min_length=low, max_length=high)]


def text(low: int, high: int):
    return Annotated[str, AfterValidator(_clean), Field(min_length=low, max_length=high)]
