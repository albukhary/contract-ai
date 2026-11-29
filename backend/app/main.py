import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import func, select

from .config import get_settings
from .db import SessionLocal
from .models import User
from .routers import analytics, auth, chat, contracts, knowledge, reviews
from .security import hash_password

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("contract-ai")


INSECURE_SECRETS = {"", "change-me"}


def _init_db() -> None:
    # The schema is managed by Alembic (`alembic upgrade head` runs in entrypoint.sh).
    s = get_settings()
    if s.jwt_secret in INSECURE_SECRETS or len(s.jwt_secret) < 32:
        raise RuntimeError("JWT_SECRET is missing or too short. Generate one with: openssl rand -hex 32")
    db = SessionLocal()
    try:
        if not db.scalar(select(func.count()).select_from(User)):
            db.add(User(email=s.admin_email.lower(), full_name=s.admin_name, role="admin",
                        password_hash=hash_password(s.admin_password)))
            db.commit()
            log.info("Created initial admin user %s", s.admin_email)
    finally:
        db.close()
    reviews._fail_stuck_reviews()

    if s.admin_password == "admin12345":
        log.warning("ADMIN_PASSWORD is the example value; change the admin password after first login")
    if not s.anthropic_api_key:
        log.warning("ANTHROPIC_API_KEY is not set; AI features will fail until it is configured")


@asynccontextmanager
async def lifespan(_: FastAPI):
    _init_db()
    yield


app = FastAPI(title="Contract Intelligence AI", version="1.0.0", lifespan=lifespan)

for r in (auth.router, contracts.router, reviews.router, knowledge.router, chat.router, analytics.router):
    app.include_router(r)


@app.get("/api/health")
def health():
    s = get_settings()
    return {"status": "ok", "model": s.claude_model, "ai_configured": bool(s.anthropic_api_key)}
