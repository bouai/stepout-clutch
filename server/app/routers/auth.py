"""Sign-in endpoints: guest accounts, emailed codes, and the session."""

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from app import auth, mailer, models, schemas
from app.database import get_db

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/guest", response_model=schemas.AuthSession, status_code=201)
def guest(db: Session = Depends(get_db)):
    """Start a new account with no email, known only to the phone that asked."""
    user = auth.create_guest(db)
    session = auth.create_session(db, user)
    return schemas.AuthSession(session_token=session.token, user=user)


@router.post("/request-link", response_model=schemas.RequestLinkResult)
def request_link(payload: schemas.RequestLink, db: Session = Depends(get_db)):
    """Start sign-in for an email.

    Emails a code if a sender is configured. Otherwise a local server returns
    the token itself, and a deployed one says email sign-in is not available.
    """
    if mailer.is_configured():
        auth.check_code_rate(db, payload.email)
        token = auth.create_login_token(db, payload.email)
        try:
            mailer.send_code(token.email, token.code)
        except mailer.SendError:
            raise HTTPException(status_code=502, detail="Could not send the email")
        return schemas.RequestLinkResult(sent=True, email_enabled=True)

    if auth.is_deployed():
        return schemas.RequestLinkResult(sent=False, email_enabled=False)

    token = auth.create_login_token(db, payload.email)
    return schemas.RequestLinkResult(
        sent=False, email_enabled=False, dev_token=token.token
    )


@router.post("/verify", response_model=schemas.AuthSession)
def verify(payload: schemas.VerifyToken, db: Session = Depends(get_db)):
    if payload.token:
        user = auth.consume_login_token(db, payload.token)
    else:
        user = auth.consume_code(db, payload.email, payload.code)
    session = auth.create_session(db, user)
    return schemas.AuthSession(session_token=session.token, user=user)


@router.get("/me", response_model=schemas.User)
def me(user: models.User = Depends(auth.get_current_user)):
    return user


@router.post("/logout", status_code=204)
def logout(
    _user: models.User = Depends(auth.get_current_user),
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    # get_current_user has already validated the bearer token; drop that session
    # row so the token can no longer be used.
    token = (authorization or "")[len("bearer ") :].strip()
    session = db.get(models.Session, token)
    if session is not None:
        db.delete(session)
        db.commit()
