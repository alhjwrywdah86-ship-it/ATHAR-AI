import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken
from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import get_settings

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Ephemeral process-level keys when env vars are omitted during local sandbox testing
_EPHEMERAL_JWT_SECRET = secrets.token_urlsafe(48)
_EPHEMERAL_FERNET_KEY = Fernet.generate_key()


def _get_jwt_secret() -> str:
    settings = get_settings()
    if settings.JWT_SECRET_KEY and len(settings.JWT_SECRET_KEY.strip()) >= 16:
        return settings.JWT_SECRET_KEY.strip()
    if settings.ENVIRONMENT.strip().lower() == "production":
        raise RuntimeError("JWT_SECRET_KEY must be configured (at least 32 characters) in production")
    return _EPHEMERAL_JWT_SECRET


def _get_fernet() -> Fernet:
    settings = get_settings()
    raw = settings.TOKEN_ENCRYPTION_KEY.strip()
    if not raw:
        if settings.ENVIRONMENT.strip().lower() == "production":
            raise RuntimeError("TOKEN_ENCRYPTION_KEY must be configured with a valid Fernet key in production")
        return Fernet(_EPHEMERAL_FERNET_KEY)
    try:
        return Fernet(raw.encode("utf-8"))
    except Exception:
        if settings.ENVIRONMENT.strip().lower() == "production":
            raise RuntimeError("TOKEN_ENCRYPTION_KEY must be a valid Fernet key in production")
        derived = base64.urlsafe_b64encode(hashlib.sha256(raw.encode("utf-8")).digest())
        return Fernet(derived)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def create_access_token(subject: str, email: str, full_name: str) -> str:
    settings = get_settings()
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": subject,
        "email": email,
        "name": full_name,
        "exp": expire,
    }
    return jwt.encode(payload, _get_jwt_secret(), algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> Optional[dict]:
    settings = get_settings()
    try:
        return jwt.decode(token, _get_jwt_secret(), algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        return None


def encrypt_social_token(plain_token: str) -> str:
    return _get_fernet().encrypt(plain_token.encode("utf-8")).decode("utf-8")


def decrypt_social_token(encrypted_token: str) -> str:
    try:
        return _get_fernet().decrypt(encrypted_token.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Unable to decrypt social access token") from exc


def mask_token_hint(plain_token: str) -> str:
    if len(plain_token) <= 8:
        return "••••••••"
    return f"{plain_token[:4]}••••{plain_token[-4:]}"


def validate_runtime_security() -> None:
    """Fail closed when production secrets are missing or weak."""
    settings = get_settings()
    if settings.ENVIRONMENT.strip().lower() != "production":
        return
    if len(settings.JWT_SECRET_KEY.strip()) < 32:
        raise RuntimeError("Production requires JWT_SECRET_KEY with at least 32 characters")
    try:
        Fernet(settings.TOKEN_ENCRYPTION_KEY.strip().encode("utf-8"))
    except Exception as exc:
        raise RuntimeError("Production requires a valid Fernet TOKEN_ENCRYPTION_KEY") from exc
    if len(settings.CRON_SECRET_KEY.strip()) < 32:
        raise RuntimeError("Production requires CRON_SECRET_KEY with at least 32 characters")
