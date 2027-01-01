from datetime import datetime, timezone

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
import asyncio
import pytest

from app.db.models import Base, PublishSchedule, User, Workspace, SocialAccount


@pytest.mark.asyncio
async def test_two_independent_workers_cannot_dispatch_same_schedule(monkeypatch):
    import app.services.publisher as publisher

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=__import__("sqlalchemy").pool.StaticPool,
    )
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with Session() as setup:
            user = User(full_name="Worker test", email="worker@example.test", password_hash="test")
            setup.add(user)
            setup.flush()
            workspace = Workspace(owner_user_id=user.id, name="Worker test", engine_status="running")
            setup.add(workspace)
            setup.flush()
            social = SocialAccount(
                workspace_id=workspace.id,
                platform="facebook",
                page_id="worker-page",
                page_name="Worker page",
                encrypted_access_token="not-used",
                connection_status="connected",
            )
            setup.add(social)
            setup.flush()
            content = __import__("app.db.models", fromlist=["ContentItem"]).ContentItem(
                workspace_id=workspace.id, category="general", title="Verified",
                body_text="Verified content for concurrent worker regression.",
                verification_status="verified",
            )
            setup.add(content)
            setup.flush()
            schedule = PublishSchedule(
                workspace_id=workspace.id,
                content_id=content.id,
                social_account_id=social.id,
                scheduled_for=datetime.now(timezone.utc),
                recurrence_rule="once",
                status="pending",
            )
            setup.add(schedule)
            setup.commit()
            schedule_id = schedule.id

        dispatch_started = asyncio.Event()
        allow_dispatch_to_finish = asyncio.Event()
        calls = 0

        async def fake_dispatch(*args, **kwargs):
            nonlocal calls
            calls += 1
            dispatch_started.set()
            await allow_dispatch_to_finish.wait()
            return True, "test-post-id", ""

        monkeypatch.setattr(publisher, "dispatch_to_meta", fake_dispatch)

        # Two independent SQLAlchemy sessions invoke the production execution
        # path. Hold worker A inside the simulated Meta request while worker B
        # attempts the same schedule; only the DB conditional UPDATE may win.
        with Session() as worker_a, Session() as worker_b:
            first = asyncio.create_task(publisher.execute_schedule_item_detailed(worker_a, schedule_id))
            await asyncio.wait_for(dispatch_started.wait(), timeout=2)
            second = await publisher.execute_schedule_item_detailed(worker_b, schedule_id)
            assert second[3] == "already_claimed"
            allow_dispatch_to_finish.set()
            first_result = await asyncio.wait_for(first, timeout=2)
            assert first_result[0] is True
            assert calls == 1

        with Session() as verify:
            row = verify.get(PublishSchedule, schedule_id)
            assert row.status == "published"
    finally:
        engine.dispose()
