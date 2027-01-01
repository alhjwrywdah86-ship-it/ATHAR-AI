import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

from app.db.models import Base, MetaUserConnection, SocialAccount, User, Workspace
import app.api.routes as routes


def test_fresh_database_upgrade_is_repeatable(tmp_path, monkeypatch):
    db_path = tmp_path / "fresh.sqlite"
    url = f"sqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    routes.get_settings.cache_clear()
    from app.core.config import get_settings
    get_settings.cache_clear()
    engine = create_engine(url)
    try:
        Base.metadata.create_all(engine)
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        command.upgrade(cfg, "head")
        command.upgrade(cfg, "head")
        inspector = inspect(engine)
        assert "meta_oauth_states" in inspector.get_table_names()
        assert "meta_user_connections" in inspector.get_table_names()
        assert "publish_quotas" in inspector.get_table_names()
        assert "processing_started_at" in {c["name"] for c in inspector.get_columns("publish_schedule")}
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
            conn.execute(text("CREATE TABLE publish_schedule (id VARCHAR(36) PRIMARY KEY, status VARCHAR(30) NOT NULL, recurrence_rule VARCHAR(40) NOT NULL)"))
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        command.upgrade(cfg, "head")
        inspector = inspect(engine)
        assert {"deceased_name", "contact_email"}.issubset(
            {c["name"] for c in inspector.get_columns("workspaces")}
        )
        assert {"processing_started_at", "quota_date"}.issubset(
            {c["name"] for c in inspector.get_columns("publish_schedule")}
        )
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
                return [{"id": "123456789", "name": "Test Page",
                         "access_token": "PAGE_TOKEN_FOR_TEST_ONLY", "tasks": ["CREATE_CONTENT"]}]

            monkeypatch.setattr(routes, "_load_meta_pages", fake_pages)
            monkeypatch.setattr(routes, "encrypt_social_token", lambda token: "encrypted:" + token)
            monkeypatch.setattr(routes, "serialize_social_account", lambda row: {
                "id": row.id, "workspace_id": row.workspace_id, "page_id": row.page_id
            })
            payload = routes.MetaPagesImportRequest(page_ids=["123456789"])
            await routes.meta_import_pages(payload, first, owner, db)
            await routes.meta_import_pages(payload, second, owner, db)

            rows = db.query(SocialAccount).filter(SocialAccount.page_id == "123456789").all()
            assert len(rows) == 2
            assert {row.workspace_id for row in rows} == {first.id, second.id}
            assert all(row.encrypted_access_token == "encrypted:PAGE_TOKEN_FOR_TEST_ONLY" for row in rows)
            assert rows[0].id != rows[1].id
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
