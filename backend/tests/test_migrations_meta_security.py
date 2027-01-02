import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import hashlib
from pathlib import Path

import pytest
from fastapi import HTTPException
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.db.models import (
    Base, ContentItem, MetaOAuthState, MetaUserConnection, PublishLog, PublishQuota,
    PublishSchedule, SocialAccount, User, Workspace,
)
from app.services.publisher import reserve_daily_publish_quota, recover_stale_processing_schedules
import app.api.routes as routes


def test_fresh_application_bootstrap_then_upgrade_is_repeatable(tmp_path, monkeypatch):
    db_path = tmp_path / "fresh.sqlite"
    url = f"sqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    routes.get_settings.cache_clear()
    from app.core.config import get_settings
    get_settings.cache_clear()
    engine = create_engine(url)
    try:
        # Production startup creates missing ORM tables first, then applies
        # the versioned migration to upgrade any older schema in place.
        Base.metadata.create_all(engine)
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        command.upgrade(cfg, "head")
        command.upgrade(cfg, "head")
        inspector = inspect(engine)
        with engine.connect() as conn:
            assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == "20270101_0002"
        assert "meta_oauth_states" in inspector.get_table_names()
        assert "meta_user_connections" in inspector.get_table_names()
        assert "publish_quotas" in inspector.get_table_names()
        assert "processing_started_at" in {c["name"] for c in inspector.get_columns("publish_schedule")}
        with engine.connect() as conn:
            assert conn.execute(text(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='uq_publish_schedule_active_dedupe'"
            )).scalar_one() == 1
    finally:
        engine.dispose()
        get_settings.cache_clear()


def test_legacy_database_upgrade_adds_missing_columns(tmp_path, monkeypatch):
    db_path = tmp_path / "legacy.sqlite"
    url = f"sqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    from app.core.config import get_settings
    get_settings.cache_clear()
    engine = create_engine(url)
    try:
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE users (id VARCHAR(36) PRIMARY KEY)"))
            conn.execute(text("CREATE TABLE workspaces (id VARCHAR(36) PRIMARY KEY, owner_user_id VARCHAR(36))"))
            conn.execute(text("""
                CREATE TABLE publish_schedule (
                    id VARCHAR(36) PRIMARY KEY,
                    status VARCHAR(30) NOT NULL
                        CONSTRAINT ck_sched_status
                        CHECK (status IN ('pending', 'processing', 'published', 'failed', 'cancelled')),
                    recurrence_rule VARCHAR(40) NOT NULL
                        CONSTRAINT ck_sched_recurrence
                        CHECK (recurrence_rule IN ('once', 'daily', 'weekly', 'fajr_adhkar', 'morning_adhkar', 'evening_adhkar'))
                )
            """))
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        command.upgrade(cfg, "head")
        inspector = inspect(engine)
        assert {"deceased_name", "contact_email"}.issubset(
            {c["name"] for c in inspector.get_columns("workspaces")}
        )
        assert {"processing_started_at", "quota_date"}.issubset(
            {c["name"] for c in inspector.get_columns("publish_schedule")}
        )
        schedule_checks = {c["name"]: c["sqltext"] for c in inspector.get_check_constraints("publish_schedule")}
        assert "uncertain" in schedule_checks["ck_sched_status"]
        assert "friday_special" in schedule_checks["ck_sched_recurrence"]
        assert {"meta_oauth_states", "meta_user_connections", "publish_quotas"}.issubset(
            set(inspector.get_table_names())
        )
    finally:
        engine.dispose()
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_meta_page_import_keeps_page_tokens_scoped_to_each_workspace(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Meta Import", email="meta-import@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            first = Workspace(owner_user_id=owner.id, name="First")
            second = Workspace(owner_user_id=owner.id, name="Second")
            db.add_all([first, second])
            db.flush()
            db.add(MetaUserConnection(
                owner_user_id=owner.id, meta_user_id="meta-user",
                encrypted_user_access_token="central-encrypted",
                granted_scopes="pages_show_list,pages_read_engagement,pages_manage_posts",
            ))
            db.commit()

            async def fake_pages(_connection):
                return [
                    {"id": "123456789", "name": "Workspace A Page",
                     "access_token": "PAGE_TOKEN_A_TEST_ONLY", "tasks": ["CREATE_CONTENT"]},
                    {"id": "987654321", "name": "Workspace B Page",
                     "access_token": "PAGE_TOKEN_B_TEST_ONLY", "tasks": ["CREATE_CONTENT"]},
                ]

            monkeypatch.setattr(routes, "_load_meta_pages", fake_pages)
            async def fake_token_debug(_client, _token):
                return {"is_valid": True, "app_id": "test-app", "user_id": "meta-user",
                        "scopes": ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
                        "expires_at": int((datetime.now(timezone.utc) + timedelta(days=30)).timestamp())}

            monkeypatch.setattr(routes, "_debug_meta_token", fake_token_debug)
            monkeypatch.setattr(routes, "encrypt_social_token", lambda token: "encrypted:" + token)
            monkeypatch.setattr(routes, "serialize_social_account", lambda row: {
                "id": row.id, "workspace_id": row.workspace_id, "page_id": row.page_id
            })
            await routes.meta_import_pages(
                routes.MetaPagesImportRequest(page_ids=["123456789"]), first, owner, db
            )
            await routes.meta_import_pages(
                routes.MetaPagesImportRequest(page_ids=["987654321"]), second, owner, db
            )

            rows = db.query(SocialAccount).all()
            by_workspace = {row.workspace_id: row for row in rows}
            assert len(rows) == 2
            assert by_workspace[first.id].page_id == "123456789"
            assert by_workspace[second.id].page_id == "987654321"
            assert by_workspace[first.id].encrypted_access_token == "encrypted:PAGE_TOKEN_A_TEST_ONLY"
            assert by_workspace[second.id].encrypted_access_token == "encrypted:PAGE_TOKEN_B_TEST_ONLY"
            assert by_workspace[first.id].encrypted_access_token != by_workspace[second.id].encrypted_access_token
    finally:
        engine.dispose()


def test_oauth_provider_error_is_not_reflected_to_frontend():
    from fastapi import Response
    import asyncio

    async def run():
        engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(engine)
        factory = sessionmaker(bind=engine)
        try:
            with factory() as db:
                request = type("RequestStub", (), {"cookies": {}})()
                response = await routes.meta_oauth_callback(
                    request=request,
                    code=None,
                    state=None,
                    error="access_denied",
                    error_description="SECRET_PROVIDER_DETAIL_SHOULD_NOT_LEAK",
                    db=db,
                )
                assert "SECRET_PROVIDER_DETAIL_SHOULD_NOT_LEAK" not in response.headers["location"]
                assert "access_denied" in response.headers["location"]
        finally:
            engine.dispose()
    asyncio.run(run())


@pytest.mark.parametrize("state_mode", ["expired", "consumed"])
def test_oauth_callback_rejects_expired_or_replayed_state(state_mode):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    raw_state = "test-state-that-must-never-be-used-in-production"
    now = datetime.now(timezone.utc)
    try:
        with factory() as db:
            user = User(full_name="OAuth Test", email="oauth-state@example.test", password_hash="test")
            db.add(user)
            db.flush()
            row = MetaOAuthState(
                state_hash=hashlib.sha256(raw_state.encode()).hexdigest(),
                owner_user_id=user.id,
                expires_at=now - timedelta(minutes=1) if state_mode == "expired" else now + timedelta(minutes=5),
                consumed_at=now if state_mode == "consumed" else None,
            )
            db.add(row)
            db.commit()
            request = SimpleNamespace(cookies={"athar_meta_oauth_state": raw_state})
            with pytest.raises(HTTPException) as exc:
                asyncio.run(routes.meta_oauth_callback(
                    request=request, code="dummy-code", state=raw_state,
                    error=None, error_description=None, db=db,
                ))
            assert exc.value.status_code == 400
    finally:
        engine.dispose()


def test_workspace_creation_is_capped_at_five_without_mutating_existing_workspace():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Workspace Owner", email="workspace-owner@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            workspaces = [Workspace(owner_user_id=owner.id, name=f"Workspace {i}") for i in range(5)]
            db.add_all(workspaces)
            db.commit()
            original = db.get(Workspace, workspaces[0].id)
            before = (original.name, original.engine_status, original.daily_post_limit)
            with pytest.raises(HTTPException) as exc:
                routes.create_workspace(routes.WorkspaceCreateRequest(name="Sixth workspace"), owner, db)
            assert exc.value.status_code == 409
            db.refresh(original)
            assert (original.name, original.engine_status, original.daily_post_limit) == before
            assert db.query(Workspace).filter(Workspace.owner_user_id == owner.id).count() == 5
    finally:
        engine.dispose()


@pytest.mark.asyncio
async def test_facebook_page_cannot_be_assigned_to_two_workspaces_of_same_owner(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Page Isolation", email="page-isolation@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            first = Workspace(owner_user_id=owner.id, name="First")
            second = Workspace(owner_user_id=owner.id, name="Second")
            db.add_all([first, second])
            db.flush()
            db.add(MetaUserConnection(
                owner_user_id=owner.id, meta_user_id="meta-user",
                encrypted_user_access_token="central-encrypted",
                granted_scopes="pages_show_list,pages_read_engagement,pages_manage_posts",
            ))
            db.add(SocialAccount(
                workspace_id=first.id, platform="facebook", page_id="123456789",
                page_name="First Page", encrypted_access_token="encrypted:first",
                connection_status="connected",
            ))
            db.commit()

            async def fake_pages(_connection):
                return [{"id": "123456789", "name": "First Page",
                         "access_token": "PAGE_TOKEN_DUPLICATE_TEST", "tasks": ["CREATE_CONTENT"]}]

            monkeypatch.setattr(routes, "_load_meta_pages", fake_pages)
            async def fake_token_debug(_client, _token):
                return {"is_valid": True, "app_id": "test-app", "user_id": "meta-user",
                        "scopes": ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]}
            monkeypatch.setattr(routes, "_debug_meta_token", fake_token_debug)
            with pytest.raises(HTTPException) as exc:
                await routes.meta_import_pages(routes.MetaPagesImportRequest(page_ids=["123456789"]), second, owner, db)
            assert exc.value.status_code == 409
            rows = db.query(SocialAccount).all()
            assert len(rows) == 1
            assert rows[0].workspace_id == first.id
            assert rows[0].encrypted_access_token == "encrypted:first"
    finally:
        engine.dispose()


def test_daily_publish_quota_is_independent_per_workspace_and_enforced_atomically():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Quota Owner", email="quota-owner@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            first = Workspace(owner_user_id=owner.id, name="Quota A", daily_post_limit=1)
            second = Workspace(owner_user_id=owner.id, name="Quota B", daily_post_limit=1)
            db.add_all([first, second])
            db.commit()

            first_reservation = reserve_daily_publish_quota(db, first)
            assert first_reservation
            assert reserve_daily_publish_quota(db, first) is None
            second_reservation = reserve_daily_publish_quota(db, second)
            assert second_reservation

            quotas = db.query(PublishQuota).all()
            assert len(quotas) == 2
            counts = {row.workspace_id: row.reserved_count for row in quotas}
            assert counts == {first.id: 1, second.id: 1}
    finally:
        engine.dispose()


def test_stale_processing_is_quarantined_without_releasing_reserved_quota():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Recovery Owner", email="recovery-owner@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            workspace = Workspace(owner_user_id=owner.id, name="Recovery", daily_post_limit=3)
            db.add(workspace)
            db.flush()
            social = SocialAccount(
                workspace_id=workspace.id, platform="facebook", page_id="555555555",
                page_name="Recovery Page", encrypted_access_token="encrypted:test",
                connection_status="connected",
            )
            db.add(social)
            db.flush()
            quota_date = datetime.now(timezone.utc).date().isoformat()
            quota = PublishQuota(workspace_id=workspace.id, quota_date=quota_date, reserved_count=1)
            db.add(quota)
            db.flush()
            schedule = PublishSchedule(
                workspace_id=workspace.id, social_account_id=social.id,
                scheduled_for=datetime.now(timezone.utc) - timedelta(hours=2),
                recurrence_rule="once", status="processing",
                processing_started_at=datetime.now(timezone.utc) - timedelta(hours=1),
                quota_date=quota_date,
            )
            db.add(schedule)
            db.commit()

            assert recover_stale_processing_schedules(db, stale_after_seconds=60, workspace_id=workspace.id) == 1
            db.refresh(schedule)
            db.refresh(quota)
            assert schedule.status == "uncertain"
            assert schedule.processing_started_at is None
            assert quota.reserved_count == 1
            assert db.query(PublishLog).filter(PublishLog.schedule_id == schedule.id).count() == 1
            assert recover_stale_processing_schedules(db, stale_after_seconds=60, workspace_id=workspace.id) == 0
            assert db.query(PublishLog).filter(PublishLog.schedule_id == schedule.id).count() == 1
    finally:
        engine.dispose()


@pytest.mark.asyncio
async def test_identical_schedule_request_is_rejected_without_creating_duplicate():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Dedup Owner", email="dedup-owner@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            workspace = Workspace(owner_user_id=owner.id, name="Dedup")
            db.add(workspace)
            db.flush()
            social = SocialAccount(
                workspace_id=workspace.id, platform="facebook", page_id="444444444",
                page_name="Dedup Page", encrypted_access_token="encrypted:test",
                connection_status="connected",
            )
            content = ContentItem(
                workspace_id=workspace.id, category="general", title="Verified",
                body_text="Test content", verification_status="verified",
            )
            db.add_all([social, content])
            db.commit()
            requested_time = datetime.now(timezone.utc) + timedelta(hours=2)
            payload = routes.ScheduleCreateRequest(
                content_id=content.id, social_account_id=social.id,
                scheduled_for=requested_time, recurrence_rule="once",
            )
            await routes.create_schedule(payload, workspace, db)
            with pytest.raises(HTTPException) as exc:
                await routes.create_schedule(payload, workspace, db)
            assert exc.value.status_code == 409
            assert db.query(PublishSchedule).filter(PublishSchedule.workspace_id == workspace.id).count() == 1
    finally:
        engine.dispose()



def test_database_unique_index_rejects_duplicate_active_schedule_rows():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Unique Owner", email="unique-owner@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            ws = Workspace(owner_user_id=owner.id, name="Unique")
            db.add(ws)
            db.flush()
            social = SocialAccount(
                workspace_id=ws.id, platform="facebook", page_id="333333333",
                page_name="Unique Page", encrypted_access_token="encrypted:test",
                connection_status="connected",
            )
            db.add(social)
            db.flush()
            scheduled_for = datetime.now(timezone.utc) + timedelta(hours=3)
            db.add(PublishSchedule(
                workspace_id=ws.id, social_account_id=social.id,
                scheduled_for=scheduled_for, recurrence_rule="once", status="pending",
            ))
            db.commit()
            db.add(PublishSchedule(
                workspace_id=ws.id, social_account_id=social.id,
                scheduled_for=scheduled_for, recurrence_rule="once", status="pending",
            ))
            with pytest.raises(IntegrityError):
                db.commit()
            db.rollback()
            assert db.query(PublishSchedule).filter(
                PublishSchedule.workspace_id == ws.id, PublishSchedule.status == "pending"
            ).count() == 1
    finally:
        engine.dispose()


def test_atomic_daily_quota_reservation_under_parallel_sessions(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'parallel-quota.sqlite'}", connect_args={"timeout": 20})
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="Parallel Quota", email="parallel-quota@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            ws = Workspace(owner_user_id=owner.id, name="Parallel", daily_post_limit=1)
            db.add(ws)
            db.commit()
            workspace_id = ws.id

        def reserve_once():
            with factory() as session:
                workspace = session.get(Workspace, workspace_id)
                return reserve_daily_publish_quota(session, workspace)

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: reserve_once(), range(2)))
        assert sum(value is not None for value in results) == 1
        with factory() as db:
            quota = db.query(PublishQuota).filter(PublishQuota.workspace_id == workspace_id).one()
            assert quota.reserved_count == 1
    finally:
        engine.dispose()


@pytest.mark.asyncio
async def test_parallel_workers_publish_once_and_stale_recovery_keeps_quota(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as setup:
            owner = User(full_name="Parallel Worker", email="parallel-worker@example.test", password_hash="test")
            setup.add(owner)
            setup.flush()
            ws = Workspace(owner_user_id=owner.id, name="Worker", daily_post_limit=2)
            setup.add(ws)
            setup.flush()
            social = SocialAccount(
                workspace_id=ws.id, platform="facebook", page_id="222222222",
                page_name="Worker Page", encrypted_access_token="encrypted:test",
                connection_status="connected",
            )
            content = ContentItem(
                workspace_id=ws.id, category="general", title="Verified worker content",
                body_text="Test body", verification_status="verified",
            )
            setup.add_all([social, content])
            setup.flush()
            schedule = PublishSchedule(
                workspace_id=ws.id, content_id=content.id, social_account_id=social.id,
                scheduled_for=datetime.now(timezone.utc) - timedelta(minutes=1),
                recurrence_rule="once", status="pending",
            )
            setup.add(schedule)
            setup.commit()
            schedule_id, workspace_id = schedule.id, ws.id

        from app.services import publisher
        calls = []

        async def fake_dispatch(*args, **kwargs):
            calls.append(1)
            await asyncio.sleep(0.05)
            return True, "test-post-1", ""

        monkeypatch.setattr(publisher, "dispatch_to_meta", fake_dispatch)

        async def worker():
            with factory() as session:
                return await publisher.execute_schedule_item_detailed(session, schedule_id)

        outcomes = await asyncio.gather(worker(), worker())
        assert len(calls) == 1
        assert sum(result[3] == "already_claimed" for result in outcomes) == 1
        with factory() as check:
            row = check.get(PublishSchedule, schedule_id)
            assert row.status == "published"
            assert check.query(PublishLog).filter(
                PublishLog.schedule_id == schedule_id, PublishLog.status == "success"
            ).count() == 1

        with factory() as db:
            row = db.get(PublishSchedule, schedule_id)
            quota_date = datetime.now(timezone.utc).date().isoformat()
            row.status = "processing"
            row.processing_started_at = datetime.now(timezone.utc) - timedelta(hours=1)
            row.quota_date = quota_date
            quota = db.query(PublishQuota).filter(
                PublishQuota.workspace_id == workspace_id,
                PublishQuota.quota_date == quota_date,
            ).one()
            quota.reserved_count = 1
            db.commit()
            assert recover_stale_processing_schedules(
                db, stale_after_seconds=60, workspace_id=workspace_id
            ) == 1
            db.refresh(row)
            db.refresh(quota)
            assert row.status == "uncertain"
            assert quota.reserved_count == 1
            result = await publisher.execute_schedule_item_detailed(db, schedule_id)
            assert result[3] == "already_claimed"
            assert db.query(PublishLog).filter(PublishLog.schedule_id == schedule_id).count() == 2
    finally:
        engine.dispose()



def test_meta_oauth_cannot_replace_the_single_personal_facebook_account():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    try:
        with factory() as db:
            owner = User(full_name="One Meta Identity", email="one-meta@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            workspace = Workspace(owner_user_id=owner.id, name="Protected workspace")
            db.add(workspace)
            db.flush()
            connection = MetaUserConnection(
                owner_user_id=owner.id,
                meta_user_id="original-meta-personal-id",
                meta_user_name="Original Account",
                encrypted_user_access_token="encrypted:original-central-token",
                granted_scopes="pages_show_list,pages_read_engagement,pages_manage_posts",
            )
            page = SocialAccount(
                workspace_id=workspace.id, platform="facebook", page_id="123456789",
                page_name="Original Page", encrypted_access_token="encrypted:original-page-token",
                connection_status="connected",
            )
            db.add_all([connection, page])
            db.commit()

            with pytest.raises(HTTPException) as exc:
                routes._assert_single_meta_identity(connection, "different-personal-account")
            assert exc.value.status_code == 409
            db.refresh(connection)
            db.refresh(page)
            assert connection.meta_user_id == "original-meta-personal-id"
            assert connection.encrypted_user_access_token == "encrypted:original-central-token"
            assert page.page_id == "123456789"
            assert page.encrypted_access_token == "encrypted:original-page-token"

            # Reauthorizing the same personal account remains supported.
            routes._assert_single_meta_identity(connection, "original-meta-personal-id")
    finally:
        engine.dispose()


@pytest.mark.asyncio
async def test_meta_page_listing_rejects_connection_missing_required_scopes(monkeypatch):
    connection = MetaUserConnection(
        owner_user_id="owner-id",
        meta_user_id="meta-user-id",
        encrypted_user_access_token="encrypted:central",
        granted_scopes="pages_show_list",
    )
    with pytest.raises(HTTPException) as exc:
        await routes._load_meta_pages(connection)
    assert exc.value.status_code == 403
    assert "صلاحيات" in exc.value.detail



@pytest.mark.asyncio
async def test_meta_refresh_validates_and_rotates_five_linked_page_tokens_atomically(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    scopes = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]
    expiry = int((datetime.now(timezone.utc) + timedelta(days=45)).timestamp())

    class FakeResponse:
        status_code = 200
        def __init__(self, payload):
            self.payload = payload
        def json(self):
            return self.payload

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, url, params=None):
            if url.endswith("/oauth/access_token"):
                return FakeResponse({"access_token": "ROTATED_PERSONAL_TOKEN", "expires_in": 5184000})
            if url.endswith("/me"):
                return FakeResponse({"id": "meta-user-five", "name": "One Personal Account"})
            if url.endswith("/me/permissions"):
                return FakeResponse({"data": [{"permission": item, "status": "granted"} for item in scopes]})
            raise AssertionError(f"Unexpected Meta URL: {url}")

    async def fake_debug(_client, _token):
        return {"is_valid": True, "app_id": "test-app", "user_id": "meta-user-five",
                "scopes": scopes, "expires_at": expiry}

    async def fake_pages(_connection):
        return [
            {"id": str(100000 + i), "name": f"Page {i}", "access_token": f"ROTATED_PAGE_TOKEN_{i}",
             "tasks": ["CREATE_CONTENT"]}
            for i in range(1, 6)
        ]

    monkeypatch.setattr(routes.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(routes, "get_settings", lambda: SimpleNamespace(
        META_APP_ID="test-app", META_APP_SECRET="test-secret", META_GRAPH_API_VERSION="v27.0"
    ))
    monkeypatch.setattr(routes, "_debug_meta_token", fake_debug)
    monkeypatch.setattr(routes, "_load_meta_pages", fake_pages)

    try:
        with factory() as db:
            owner = User(full_name="Five Pages", email="five-pages@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            workspaces = [Workspace(owner_user_id=owner.id, name=f"Workspace {i}") for i in range(1, 6)]
            db.add_all(workspaces)
            db.flush()
            connection = MetaUserConnection(
                owner_user_id=owner.id, meta_user_id="meta-user-five",
                encrypted_user_access_token=routes.encrypt_social_token("OLD_PERSONAL_TOKEN"),
                token_expires_at=datetime.now(timezone.utc) + timedelta(days=10),
                granted_scopes=",".join(scopes),
            )
            db.add(connection)
            accounts = []
            for i, ws in enumerate(workspaces, start=1):
                account = SocialAccount(
                    workspace_id=ws.id, platform="facebook", page_id=str(100000 + i),
                    page_name=f"Page {i}",
                    encrypted_access_token=routes.encrypt_social_token(f"OLD_PAGE_TOKEN_{i}"),
                    token_expires_at=datetime.now(timezone.utc) + timedelta(days=10),
                    connection_status="connected",
                )
                db.add(account)
                accounts.append(account)
            db.commit()

            result = await routes.meta_refresh_tokens(owner, db)
            assert result["refreshed"] is True
            assert result["pages_refreshed"] == 5
            assert routes.decrypt_social_token(connection.encrypted_user_access_token) == "ROTATED_PERSONAL_TOKEN"
            assert connection.meta_user_id == "meta-user-five"
            for i, account in enumerate(accounts, start=1):
                assert routes.decrypt_social_token(account.encrypted_access_token) == f"ROTATED_PAGE_TOKEN_{i}"
                assert account.connection_status == "connected"
                assert account.token_expires_at is not None
    finally:
        engine.dispose()


@pytest.mark.asyncio
async def test_meta_refresh_failure_keeps_all_old_page_tokens_unchanged(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    scopes = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]

    class FakeResponse:
        status_code = 200
        def __init__(self, payload):
            self.payload = payload
        def json(self):
            return self.payload

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, url, params=None):
            if url.endswith("/oauth/access_token"):
                return FakeResponse({"access_token": "NEW_PERSONAL_TOKEN", "expires_in": 3600})
            if url.endswith("/me"):
                return FakeResponse({"id": "meta-user-atomic", "name": "One Account"})
            if url.endswith("/me/permissions"):
                return FakeResponse({"data": [{"permission": item, "status": "granted"} for item in scopes]})
            raise AssertionError(url)

    async def fake_debug(_client, _token):
        return {"is_valid": True, "app_id": "test-app", "user_id": "meta-user-atomic", "scopes": scopes}

    async def incomplete_pages(_connection):
        return [{"id": "200001", "name": "Only Page 1", "access_token": "NEW_PAGE_TOKEN",
                 "tasks": ["CREATE_CONTENT"]}]

    monkeypatch.setattr(routes.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(routes, "get_settings", lambda: SimpleNamespace(
        META_APP_ID="test-app", META_APP_SECRET="test-secret", META_GRAPH_API_VERSION="v27.0"
    ))
    monkeypatch.setattr(routes, "_debug_meta_token", fake_debug)
    monkeypatch.setattr(routes, "_load_meta_pages", incomplete_pages)

    try:
        with factory() as db:
            owner = User(full_name="Atomic Refresh", email="atomic-refresh@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            workspaces = [Workspace(owner_user_id=owner.id, name=f"Atomic {i}") for i in range(5)]
            db.add_all(workspaces)
            db.flush()
            connection = MetaUserConnection(
                owner_user_id=owner.id, meta_user_id="meta-user-atomic",
                encrypted_user_access_token=routes.encrypt_social_token("OLD_PERSONAL_TOKEN"),
                granted_scopes=",".join(scopes),
            )
            db.add(connection)
            accounts = []
            for i, ws in enumerate(workspaces, start=1):
                account = SocialAccount(
                    workspace_id=ws.id, platform="facebook", page_id=str(200000 + i),
                    page_name=f"Atomic Page {i}",
                    encrypted_access_token=routes.encrypt_social_token(f"OLD_PAGE_TOKEN_{i}"),
                    connection_status="connected",
                )
                db.add(account)
                accounts.append(account)
            db.commit()
            with pytest.raises(HTTPException) as exc:
                await routes.meta_refresh_tokens(owner, db)
            assert exc.value.status_code == 409
            db.expire_all()
            assert routes.decrypt_social_token(connection.encrypted_user_access_token) == "OLD_PERSONAL_TOKEN"
            for i, account in enumerate(accounts, start=1):
                db.refresh(account)
                assert routes.decrypt_social_token(account.encrypted_access_token) == f"OLD_PAGE_TOKEN_{i}"
    finally:
        engine.dispose()



@pytest.mark.asyncio
async def test_meta_oauth_callback_debug_validates_user_token_before_persisting(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    scopes = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]

    class FakeResponse:
        status_code = 200
        def __init__(self, payload):
            self.payload = payload
        def json(self):
            return self.payload

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, url, params=None):
            if url.endswith("/oauth/access_token") and params.get("code"):
                return FakeResponse({"access_token": "SHORT_USER_TOKEN"})
            if url.endswith("/oauth/access_token") and params.get("grant_type") == "fb_exchange_token":
                return FakeResponse({"access_token": "LONG_USER_TOKEN"})
            if url.endswith("/me"):
                return FakeResponse({"id": "meta-oauth-user", "name": "Verified Account"})
            if url.endswith("/me/permissions"):
                return FakeResponse({"data": [{"permission": scope, "status": "granted"} for scope in scopes]})
            raise AssertionError(f"Unexpected Meta endpoint: {url}")

    async def fake_debug(_client, token):
        assert token == "LONG_USER_TOKEN"
        return {
            "is_valid": True, "app_id": "test-app", "user_id": "meta-oauth-user",
            "scopes": scopes,
            "expires_at": int((datetime.now(timezone.utc) + timedelta(days=45)).timestamp()),
        }

    monkeypatch.setattr(routes.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(routes, "get_settings", lambda: SimpleNamespace(
        META_APP_ID="test-app", META_APP_SECRET="test-secret",
        META_REDIRECT_URI="https://athar-test.example/api/v1/meta/oauth/callback",
        META_GRAPH_API_VERSION="v27.0",
        META_OAUTH_FRONTEND_URL="https://athar-test.example/frontend/",
    ))
    monkeypatch.setattr(routes, "_debug_meta_token", fake_debug)
    monkeypatch.setattr(routes, "encrypt_social_token", lambda token: "encrypted:" + token)
    try:
        with factory() as db:
            owner = User(full_name="OAuth Validated", email="oauth-validated@example.test", password_hash="test")
            db.add(owner)
            db.flush()
            raw_state = "oauth-state-for-valid-token-test"
            db.add(MetaOAuthState(
                state_hash=hashlib.sha256(raw_state.encode()).hexdigest(),
                owner_user_id=owner.id,
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
            ))
            db.commit()
            request = SimpleNamespace(cookies={"athar_meta_oauth_state": raw_state})
            response = await routes.meta_oauth_callback(
                request=request, code="test-code", state=raw_state,
                error=None, error_description=None, db=db,
            )
            assert response.status_code == 302
            connection = db.query(MetaUserConnection).filter_by(owner_user_id=owner.id).one()
            assert connection.meta_user_id == "meta-oauth-user"
            assert connection.encrypted_user_access_token == "encrypted:LONG_USER_TOKEN"
            assert connection.token_expires_at is not None
            assert set(connection.granted_scopes.split(",")) == set(scopes)
    finally:
        engine.dispose()
