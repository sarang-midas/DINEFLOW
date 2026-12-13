"""Small, dependency-light password and signed-token helpers."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any

TOKEN_TTL_SECONDS = 60 * 60 * 12


def _signing_secret() -> bytes:
    secret = os.getenv("SECRET_KEY", "").strip()
    if not secret and os.getenv("VERCEL") == "1":
        raise RuntimeError("SECRET_KEY must be configured in the Vercel project environment.")
    if not secret:
        secret = "local-development-secret-change-me"
    return secret.encode("utf-8")


def _b64encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def _b64decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    rounds = 310_000
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, rounds)
    return f"pbkdf2_sha256${rounds}${_b64encode(salt)}${_b64encode(digest)}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, rounds_text, salt_text, digest_text = encoded.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), _b64decode(salt_text), int(rounds_text)
        )
        return hmac.compare_digest(candidate, _b64decode(digest_text))
    except (ValueError, TypeError):
        return False


def create_access_token(subject: str, role: str, name: str) -> str:
    now = int(time.time())
    payload = {"sub": subject, "role": role, "name": name, "iat": now, "exp": now + TOKEN_TTL_SECONDS}
    encoded = _b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signature = hmac.new(_signing_secret(), encoded.encode("ascii"), hashlib.sha256).digest()
    return f"{encoded}.{_b64encode(signature)}"


def decode_access_token(token: str) -> dict[str, Any] | None:
    try:
        encoded, supplied_signature = token.split(".", 1)
        expected = _b64encode(hmac.new(_signing_secret(), encoded.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(expected, supplied_signature):
            return None
        payload = json.loads(_b64decode(encoded))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if not payload.get("sub"):
            return None
        return payload
    except (ValueError, TypeError, json.JSONDecodeError):
        return None
