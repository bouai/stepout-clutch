"""Sends sign-in codes through Resend's HTTP API.

HTTP rather than SMTP because free hosting tiers commonly block SMTP ports.
"""

import logging
import os

import httpx

logger = logging.getLogger(__name__)


class SendError(RuntimeError):
    pass


def is_configured() -> bool:
    return bool(os.getenv("RESEND_API_KEY") and os.getenv("EMAIL_SENDER"))


def send_code(to: str, code: str) -> None:
    try:
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}"},
            json={
                "from": os.environ["EMAIL_SENDER"],
                "to": [to],
                "subject": f"{code} is your StepOut code",
                "text": (
                    f"Your StepOut sign-in code is {code}.\n\n"
                    "It works for 15 minutes. If you did not ask for it, ignore "
                    "this email."
                ),
            },
            timeout=10,
        )
        response.raise_for_status()
    except httpx.HTTPStatusError as error:
        # The body says why, e.g. an unverified sender. It never has the key.
        logger.error("Resend refused a sign-in email: %s", error.response.text)
        raise SendError from error
    except httpx.HTTPError as error:
        logger.error("Could not reach Resend: %s", error)
        raise SendError from error
