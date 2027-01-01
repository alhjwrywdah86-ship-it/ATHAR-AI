from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.routes import get_owned_workspace
from app.db.models import Base, ContentItem, PublishSchedule, SocialAccount, User, Workspace
from app.services.publisher import run_due_schedules_tick


@pytest.fixture()
def db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    session = factory()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def make_user(db, email):
    user = User(full_name="Test User", email=email, password_hash="test-hash", is_active=True)
    db.add(user)
    db.flush()
    return user


def make_workspace(db, owner, name, status="running"):
    ws = Workspace(owner_user_id=owner.id, name=name, engine_status=status, timezone="Asia/Aden", daily_post_limit=6)
    db.add(ws)
    db.flush()
    return ws


def test_workspace_lookup_rejects_another_users_workspace(db):
    owner_a = make_user(db, "a@example.test")
    owner_b = make_user(db, "b@example.test")
    workspace_b = make_workspace(db, owner_b, "Private workspace")
    db.commit()

    with pytest.raises(HTTPException) as exc:
        get_owned_workspace(workspace_b.id, owner_a, db)

    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_workspace_scoped_tick_does_not_process_other_workspace(db):
    owner_a = make_user(db, "a@example.test")
    owner_b = make_user(db, "b@example.test")
    workspace_a = make_workspace(db, owner_a, "Workspace A")
    workspace_b = make_workspace(db, owner_b, "Workspace B")

    social_b = SocialAccount(
        workspace_id=workspace_b.id,
        platform="facebook",
        page_id="123456789",
        page_name="Test Page",
        encrypted_access_token="unused",
        connection_status="connected",
    )
    content_b = ContentItem(
        workspace_id=workspace_b.id,
        category="general",
        title="Verified content",
        body_text="A sufficiently long verified test body.",
        verification_status="verified",
    )
    db.add_all([social_b, content_b])
    db.flush()
    due = PublishSchedule(
        workspace_id=workspace_b.id,
        content_id=content_b.id,
        social_account_id=social_b.id,
        scheduled_for=datetime.now(timezone.utc) - timedelta(minutes=1),
        recurrence_rule="once",
        status="pending",
    )
    db.add(due)
    db.commit()

    result = await run_due_schedules_tick(db, workspace_id=workspace_a.id)

    db.refresh(due)
    assert result["due"] == 0
    assert due.status == "pending"


@pytest.mark.asyncio
async def test_scheduler_ignores_paused_workspace(db):
    owner = make_user(db, "paused@example.test")
    workspace = make_workspace(db, owner, "Paused", status="paused")
    social = SocialAccount(
        workspace_id=workspace.id,
        platform="facebook",
        page_id="123456789",
        page_name="Test Page",
        encrypted_access_token="unused",
        connection_status="connected",
    )
    content = ContentItem(
        workspace_id=workspace.id,
        category="general",
        title="Verified content",
        body_text="A sufficiently long verified test body.",
        verification_status="verified",
    )
    db.add_all([social, content])
    db.flush()
    due = PublishSchedule(
        workspace_id=workspace.id,
        content_id=content.id,
        social_account_id=social.id,
        scheduled_for=datetime.now(timezone.utc) - timedelta(minutes=1),
        recurrence_rule="once",
        status="pending",
    )
    db.add(due)
    db.commit()

    result = await run_due_schedules_tick(db)

    db.refresh(due)
    assert result["due"] == 0
    assert due.status == "pending"
