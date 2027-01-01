"""Regression tests for scheduler safety across independent worker sessions."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.models import Base, ContentItem, PublishSchedule, SocialAccount, User, Workspace
import app.services.publisher as publisher


@pytest.mark.asyncio
async def test_two_independent_workers_dispatch_a_schedule_only_once(tmp_path, monkeypatch):
    db_path = tmp_path / "multi-worker.sqlite"
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False, "timeout": 10},
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    setup = factory()
    owner = User(full_name="Worker Test", email="workers@example.test", password_hash="test")
    setup.add(owner)
    setup.flush()
    workspace = Workspace(
        owner_user_id=owner.id,
        name="Worker isolation",
        engine_status="running",
        timezone="Asia/Aden",
        daily_post_limit=5,
    )
    setup.add(workspace)
    setup.flush()
    social = SocialAccount(
        workspace_id=workspace.id,
        platform="facebook",
        page_id="worker-page",
        page_name="Worker page",
        encrypted_access_token="placeholder",
        connection_status="connected",
    )
    content = ContentItem(
        workspace_id=workspace.id,
        category="general",
        title="Verified worker content",
        body_text="This is sufficiently long verified test content.",
        verification_status="verified",
    )
    setup.add_all([social, content])
    setup.flush()
    schedule = PublishSchedule(
        workspace_id=workspace.id,
        content_id=content.id,
        social_account_id=social.id,
        scheduled_for=datetime.now(timezone.utc) - timedelta(minutes=1),
        recurrence_rule="once",
        status="pending",
    )
    setup.add(schedule)
    setup.commit()
    schedule_id = schedule.id
    setup.close()

    dispatch_calls = []

    async def fake_dispatch(*args, **kwargs):
        dispatch_calls.append(1)
        # Give the second worker a chance to attempt the same claim while
        # the first worker is awaiting the external publishing operation.
        await asyncio.sleep(0.05)
        return True, "test-post-id", ""

    monkeypatch.setattr(publisher, "dispatch_to_meta", fake_dispatch)

    async def run_worker():
        with factory() as session:
            return await publisher.execute_schedule_item_detailed(session, schedule_id)

    results = await asyncio.gather(run_worker(), run_worker())

    with factory() as verify:
        final_schedule = verify.get(PublishSchedule, schedule_id)
        assert final_schedule.status == "published"

    assert len(dispatch_calls) == 1
    assert sum(1 for result in results if result[0]) == 1
    engine.dispose()


def test_restart_recovery_quarantines_stale_processing_job_once(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'restart.sqlite'}")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with factory() as db:
        owner = User(full_name="Restart Test", email="restart@example.test", password_hash="test")
        db.add(owner)
        db.flush()
        workspace = Workspace(owner_user_id=owner.id, name="Restart workspace")
        db.add(workspace)
        db.flush()
        social = SocialAccount(
            workspace_id=workspace.id,
            platform="facebook",
            page_id="restart-page",
            page_name="Restart page",
            encrypted_access_token="placeholder",
            connection_status="connected",
        )
        db.add(social)
        db.flush()
        schedule = PublishSchedule(
            workspace_id=workspace.id,
            social_account_id=social.id,
            scheduled_for=datetime.now(timezone.utc) - timedelta(hours=1),
            recurrence_rule="once",
            status="processing",
            processing_started_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        db.add(schedule)
        db.commit()
        schedule_id = schedule.id

    # Simulate a fresh server process: a new DB session performs recovery.
    with factory() as restarted_worker:
        first_recovery = publisher.recover_stale_processing_schedules(
            restarted_worker, stale_after_seconds=300
        )
        second_recovery = publisher.recover_stale_processing_schedules(
            restarted_worker, stale_after_seconds=300
        )
        recovered_schedule = restarted_worker.get(PublishSchedule, schedule_id)

    assert first_recovery == 1
    assert second_recovery == 0
    assert recovered_schedule.status == "uncertain"
    engine.dispose()
