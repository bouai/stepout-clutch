"""Authentication: guest accounts, emailed sign-in codes and bearer sessions.

A guest gets an account of their own at once, tied to that phone. Signing in
with an email sends a six-digit code when a sender is configured. Locally there
is no inbox, so the API hands the sign-in token straight back instead; a
deployed server must never do that, or anyone could sign in as anyone.
"""

import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session as DbSession

from app import models
from app.database import get_db

LOGIN_TOKEN_TTL = timedelta(minutes=15)
MAX_CODE_ATTEMPTS = 5
MAX_CODES_PER_HOUR = 5

# `.invalid` is reserved, so no real inbox can ever claim a guest's account.
GUEST_DOMAIN = "guest.stepout.invalid"


def is_deployed() -> bool:
    """True on a public server. Render sets RENDER itself, as a backstop."""
    return os.getenv("APP_ENV") == "production" or bool(os.getenv("RENDER"))


def _new_token() -> str:
    return secrets.token_urlsafe(32)


def normalise_email(email: str) -> str:
    return email.strip().lower()


def create_login_token(db: DbSession, email: str) -> models.LoginToken:
    token = models.LoginToken(
        token=_new_token(),
        email=normalise_email(email),
        code=f"{secrets.randbelow(1_000_000):06d}",
        expires_at=datetime.now(timezone.utc) + LOGIN_TOKEN_TTL,
    )
    db.add(token)
    db.commit()
    db.refresh(token)
    return token


def check_code_rate(db: DbSession, email: str) -> None:
    """Caps codes per address, which bounds both guessing and inbox spam."""
    # Tokens carry their expiry, not their creation, so shift the window.
    since = datetime.now(timezone.utc) - timedelta(hours=1) + LOGIN_TOKEN_TTL
    recent = (
        db.query(models.LoginToken)
        .filter(
            models.LoginToken.email == normalise_email(email),
            models.LoginToken.expires_at > since,
        )
        .count()
    )
    if recent >= MAX_CODES_PER_HOUR:
        raise HTTPException(status_code=429, detail="Too many codes requested")


def consume_code(db: DbSession, email: str, code: str) -> models.User:
    """Validate an emailed code and return (creating) its user."""
    invalid = HTTPException(status_code=400, detail="Invalid or expired code")

    # Only the newest code counts, so asking again retires the last one.
    latest = (
        db.query(models.LoginToken)
        .filter(models.LoginToken.email == normalise_email(email))
        .order_by(models.LoginToken.expires_at.desc())
        .first()
    )
    if latest is None:
        raise invalid

    # Count the try before checking it, in one statement, so parallel guesses
    # cannot share an attempt.
    counted = (
        db.query(models.LoginToken)
        .filter(
            models.LoginToken.token == latest.token,
            models.LoginToken.attempts < MAX_CODE_ATTEMPTS,
        )
        .update(
            {models.LoginToken.attempts: models.LoginToken.attempts + 1},
            synchronize_session=False,
        )
    )
    db.commit()
    if not counted or not hmac.compare_digest(
        (latest.code or "").encode(), code.strip().encode()
    ):
        raise invalid
    return consume_login_token(db, latest.token)


def create_guest(db: DbSession) -> models.User:
    user = models.User(email=f"{secrets.token_hex(16)}@{GUEST_DOMAIN}")
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def consume_login_token(db: DbSession, token: str) -> models.User:
    """Validate a sign-in token and return (creating) its user.

    A token is single-use and time-limited; the user record is created on first
    successful login, so "register" and "log in" are the same action.
    """
    record = db.get(models.LoginToken, token)
    now = datetime.now(timezone.utc)
    # SQLite hands datetimes back naive; compare in the same space.
    expires = record.expires_at if record else None
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)

    if record is None or record.consumed or expires < now:
        raise HTTPException(status_code=400, detail="Invalid or expired login link")

    record.consumed = True

    user = db.query(models.User).filter(models.User.email == record.email).first()
    if user is None:
        user = models.User(email=record.email)
        db.add(user)
        db.flush()

    db.commit()
    db.refresh(user)
    return user


def create_session(db: DbSession, user: models.User) -> models.Session:
    session = models.Session(token=_new_token(), user_id=user.id)
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


def get_current_user(
    authorization: str | None = Header(default=None),
    db: DbSession = Depends(get_db),
) -> models.User:
    """Resolve the bearer token to a user, or 401.

    Every data endpoint depends on this, so an unauthenticated request can never
    see or touch another account's trips.
    """
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")

    token = authorization[len("bearer ") :].strip()
    session = db.get(models.Session, token)
    if session is None:
        raise HTTPException(status_code=401, detail="Session expired")

    user = db.get(models.User, session.user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="Session expired")
    return user
