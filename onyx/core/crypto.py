"""Fernet encryption for connector secrets. Raw tokens never leave this module in logs."""

from __future__ import annotations

import base64
import hashlib
import os
from functools import lru_cache
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

from core.config import Settings

SALT = b"onyx-7.3-connector-fernet-v1"
ITERATIONS = 200_000


class CryptoError(ValueError):
    pass


def _secret_material(settings: Settings) -> bytes:
    explicit = (getattr(settings, "onyx_connector_key", None) or os.environ.get("ONYX_CONNECTOR_KEY") or "").strip()
    if explicit:
        return explicit.encode("utf-8")
    key_file = Path(getattr(settings, "onyx_connector_key_file", "") or "/opt/onyx/ops/connector.key")
    if key_file.is_file():
        text = key_file.read_text(encoding="utf-8").strip()
        if text:
            return text.encode("utf-8")
    jwt = (settings.onyx_jwt_secret or "").strip()
    token = (settings.onyx_api_token or "").strip()
    material = f"{jwt}|{token}|onyx-connectors".encode("utf-8")
    if not jwt and not token:
        raise CryptoError("липсва ключ за криптиране на конектори")
    return material


def derive_fernet_key(settings: Settings) -> bytes:
    return _derived(_secret_material(settings))


@lru_cache(maxsize=4)
def _derived(material: bytes) -> bytes:
    """Slow on purpose, so the same key is worked out once and not at every letter."""
    kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=SALT, iterations=ITERATIONS)
    return base64.urlsafe_b64encode(kdf.derive(material))


def fernet_for(settings: Settings) -> Fernet:
    return Fernet(derive_fernet_key(settings))


def encrypt_secret(settings: Settings, plaintext: str) -> str:
    if plaintext is None:
        raise CryptoError("липсва тайна за запис")
    token = fernet_for(settings).encrypt(str(plaintext).encode("utf-8"))
    return token.decode("ascii")


def decrypt_secret(settings: Settings, ciphertext: str) -> str:
    try:
        return fernet_for(settings).decrypt(str(ciphertext).encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError) as exc:
        raise CryptoError("тайната не може да се разчете") from exc


def fingerprint(value: str) -> str:
    digest = hashlib.sha256(str(value).encode("utf-8")).hexdigest()
    return digest[:12]
