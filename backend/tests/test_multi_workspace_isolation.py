from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.routes import get_owned_workspace
from app.db.models import Base, ContentItem, PublishQuota, PublishSchedule, SocialAccount, User, Workspace
from app.services.publisher import reserve_daily_publish_quota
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



def test_daily_quota_is_reserved_atomically_and_limited_per_workspace(db):
    owner = make_user(db, "quota@example.test")
    workspace = make_workspace(db, owner, "Quota workspace")
    workspace.daily_post_limit = 2
    db.commit()

    first = reserve_daily_publish_quota(db, workspace)
    second = reserve_daily_publish_quota(db, workspace)
    third = reserve_daily_publish_quota(db, workspace)

    assert first is not None
    assert second is not None
    assert third is None
    row = db.query(PublishQuota).filter(PublishQuota.workspace_id == workspace.id).one()
    assert row.reserved_count == 2


def test_stale_processing_job_becomes_uncertain_not_pending(db):
    from datetime import datetime, timedelta, timezone
    from app.services.publisher import recover_stale_processing_schedules

    owner = make_user(db, "stale@example.test")
    workspace = make_workspace(db, owner, "Stale workspace")
    social = SocialAccount(
        workspace_id=workspace.id,
        platform="facebook",
        page_id="987654321",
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
    schedule = PublishSchedule(
        workspace_id=workspace.id,
        content_id=content.id,
        social_account_id=social.id,
        scheduled_for=datetime.now(timezone.utc) - timedelta(hours=1),
        recurrence_rule="once",
        status="processing",
        processing_started_at=datetime.now(timezone.utc) - timedelta(hours=1),
    )
    db.add(schedule)
    db.commit()

    recovered = recover_stale_processing_schedules(db, stale_after_seconds=300)
    db.refresh(schedule)
    assert recovered == 1
    assert schedule.status == "uncertain"


def test_daily_quota_is_independent_per_workspace(db):
    owner = make_user(db, "independent-quota@example.test")
    first_workspace = make_workspace(db, owner, "First")
    second_workspace = make_workspace(db, owner, "Second")
    first_workspace.daily_post_limit = 1
    second_workspace.daily_post_limit = 1
    db.commit()

    first_reservation = reserve_daily_publish_quota(db, first_workspace)
    second_reservation = reserve_daily_publish_quota(db, second_workspace)
    second_over_limit = reserve_daily_publish_quota(db, second_workspace)

    assert first_reservation is not None
    assert second_reservation is not None
    assert second_over_limit is None


def test_meta_oauth_state_and_central_connection_tables_exist(db):
    from app.db.models import MetaOAuthState, MetaUserConnection

    owner = make_user(db, "meta-oauth@example.test")
    state = MetaOAuthState(
        state_hash="a" * 64,
        owner_user_id=owner.id,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
    )
    connection = MetaUserConnection(
        owner_user_id=owner.id,
        meta_user_id="meta-user-1",
        meta_user_name="Test Account",
        encrypted_user_access_token="encrypted-token-placeholder",
        granted_scopes="pages_show_list,pages_read_engagement,pages_manage_posts",
    )
    db.add_all([state, connection])
    db.commit()

    assert db.query(MetaOAuthState).filter_by(owner_user_id=owner.id).count() == 1
    assert db.query(MetaUserConnection).filter_by(owner_user_id=owner.id).count() == 1

@pytest.mark.asyncio
async def test_definite_meta_rejection_releases_daily_quota(db, monkeypatch):
    import app.services.publisher as publisher

    owner = make_user(db, "reject-quota@example.test")
    workspace = make_workspace(db, owner, "Reject quota")
    social = SocialAccount(
        workspace_id=workspace.id,
        platform="facebook",
        page_id="111222333",
        page_name="Reject test page",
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
    schedule = PublishSchedule(
        workspace_id=workspace.id,
        content_id=content.id,
        social_account_id=social.id,
        scheduled_for=datetime.now(timezone.utc) - timedelta(minutes=1),
        recurrence_rule="once",
        status="pending",
    )
    db.add(schedule)
    db.commit()

    async def rejected(*args, **kwargs):
        return False, "", "META_REJECTED: permission denied"

    monkeypatch.setattr(publisher, "dispatch_to_meta", rejected)
    ok, _, _, code = await publisher.execute_schedule_item_detailed(db, schedule.id)

    db.refresh(schedule)
    quota = db.query(PublishQuota).filter_by(workspace_id=workspace.id).one()
    assert not ok
    assert code == "failed"
    assert schedule.status == "failed"
    assert schedule.quota_date == quota.quota_date
    assert quota.reserved_count == 0


@pytest.mark.asyncio
async def test_ambiguous_meta_result_keeps_daily_quota_reserved(db, monkeypatch):
    import app.services.publisher as publisher

    owner = make_user(db, "uncertain-quota@example.test")
    workspace = make_workspace(db, owner, "Uncertain quota")
    social = SocialAccount(
        workspace_id=workspace.id,
        platform="facebook",
        page_id="444555666",
        page_name="Uncertain test page",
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
    schedule = PublishSchedule(
        workspace_id=workspace.id,
        content_id=content.id,
        social_account_id=social.id,
        scheduled_for=datetime.now(timezone.utc) - timedelta(minutes=1),
        recurrence_rule="once",
        status="pending",
    )
    db.add(schedule)
    db.commit()

    async def uncertain(*args, **kwargs):
        return False, "", "META_UNCERTAIN: request timed out"

    monkeypatch.setattr(publisher, "dispatch_to_meta", uncertain)
    ok, _, _, code = await publisher.execute_schedule_item_detailed(db, schedule.id)

    db.refresh(schedule)
    quota = db.query(PublishQuota).filter_by(workspace_id=workspace.id).one()
    assert not ok
    assert code == "uncertain"
    assert schedule.status == "uncertain"
    assert schedule.quota_date == quota.quota_date
    assert quota.reserved_count == 1

def test_confirmed_not_published_releases_original_quota_reservation(db):
    from app.api.routes import UncertainResolutionRequest, resolve_uncertain_schedule
    from app.db.models import PublishQuota

    owner = make_user(db, "manual-resolution@example.test")
    workspace = make_workspace(db, owner, "Manual resolution")
    social = SocialAccount(
        workspace_id=workspace.id,
        platform="facebook",
        page_id="777888999",
        page_name="Manual resolution page",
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
    quota_date = datetime.now(timezone.utc).date().isoformat()
    quota = PublishQuota(
        workspace_id=workspace.id,
        quota_date=quota_date,
        reserved_count=1,
    )
    db.add(quota)
    schedule = PublishSchedule(
        workspace_id=workspace.id,
        content_id=content.id,
        social_account_id=social.id,
        scheduled_for=datetime.now(timezone.utc) - timedelta(minutes=1),
        recurrence_rule="once",
        status="uncertain",
        quota_date=quota_date,
    )
    db.add(schedule)
    db.commit()

    result = resolve_uncertain_schedule(
        schedule.id,
        UncertainResolutionRequest(resolution="not_published"),
        workspace,
        db,
    )

    db.refresh(schedule)
    db.refresh(quota)
    assert result["resolved"] is True
    assert schedule.status == "failed"
    assert quota.reserved_count == 0
