from datetime import datetime, timezone

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.models import Base, PublishSchedule, User, Workspace, SocialAccount


def test_two_independent_workers_cannot_claim_same_schedule():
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
            schedule = PublishSchedule(
                workspace_id=workspace.id,
                social_account_id=social.id,
                scheduled_for=datetime.now(timezone.utc),
                recurrence_rule="once",
                status="pending",
            )
            setup.add(schedule)
            setup.commit()
            schedule_id = schedule.id

        # Separate database sessions model separate worker processes. The
        # conditional UPDATE is the cross-process claim boundary; an in-memory
        # asyncio lock cannot provide this guarantee across workers.
        with Session() as worker_a, Session() as worker_b:
            claimed_a = (
                worker_a.query(PublishSchedule)
                .filter(PublishSchedule.id == schedule_id, PublishSchedule.status == "pending")
                .update(
                    {"status": "processing", "processing_started_at": datetime.now(timezone.utc)},
                    synchronize_session=False,
                )
            )
            worker_a.commit()

            claimed_b = (
                worker_b.query(PublishSchedule)
                .filter(PublishSchedule.id == schedule_id, PublishSchedule.status == "pending")
                .update(
                    {"status": "processing", "processing_started_at": datetime.now(timezone.utc)},
                    synchronize_session=False,
                )
            )
            worker_b.commit()

            assert claimed_a == 1
            assert claimed_b == 0
            with Session() as verify:
                row = verify.get(PublishSchedule, schedule_id)
                assert row.status == "processing"
    finally:
        engine.dispose()
