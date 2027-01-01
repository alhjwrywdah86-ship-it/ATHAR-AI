"""Enforce active schedule idempotency at the database layer."""
from alembic import op
from sqlalchemy import inspect, text

revision = "20270101_0002"
down_revision = "20270101_0001"
branch_labels = None
depends_on = None

INDEX_NAME = "uq_publish_schedule_active_dedupe"


def upgrade():
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    if "publish_schedule" not in tables:
        return

    columns = {column["name"] for column in inspect(bind).get_columns("publish_schedule")}
    required = {
        "workspace_id", "social_account_id", "content_id", "card_design_id",
        "scheduled_for", "recurrence_rule", "status",
    }
    # Some legacy migration fixtures intentionally contain only a partial
    # schedule table. Defer this index until the complete application schema exists.
    if not required.issubset(columns):
        return

    # Keep the oldest active row in each duplicate group and quarantine the
    # extras before adding the unique index. Cancelled history is retained.
    bind.execute(text("""
        UPDATE publish_schedule
        SET status = 'cancelled', processing_started_at = NULL
        WHERE status IN ('pending', 'processing')
          AND EXISTS (
            SELECT 1 FROM publish_schedule AS older
            WHERE older.id < publish_schedule.id
              AND older.status IN ('pending', 'processing')
              AND older.workspace_id = publish_schedule.workspace_id
              AND older.social_account_id = publish_schedule.social_account_id
              AND COALESCE(older.content_id, '') = COALESCE(publish_schedule.content_id, '')
              AND COALESCE(older.card_design_id, '') = COALESCE(publish_schedule.card_design_id, '')
              AND older.scheduled_for = publish_schedule.scheduled_for
              AND older.recurrence_rule = publish_schedule.recurrence_rule
          )
    """))

    existing = {item["name"] for item in inspect(bind).get_indexes("publish_schedule")}
    if bind.dialect.name == "sqlite":
        existing.update(
            row[0] for row in bind.execute(
                text("SELECT name FROM sqlite_master WHERE type='index'")
            ).all()
        )
    if INDEX_NAME not in existing:
        op.create_index(
            INDEX_NAME,
            "publish_schedule",
            [
                "workspace_id",
                "social_account_id",
                text("COALESCE(content_id, '')"),
                text("COALESCE(card_design_id, '')"),
                "scheduled_for",
                "recurrence_rule",
            ],
            unique=True,
            sqlite_where=text("status IN ('pending', 'processing')"),
            postgresql_where=text("status IN ('pending', 'processing')"),
        )


def downgrade():
    bind = op.get_bind()
    if "publish_schedule" in inspect(bind).get_table_names():
        existing = {item["name"] for item in inspect(bind).get_indexes("publish_schedule")}
        if INDEX_NAME in existing:
            op.drop_index(INDEX_NAME, table_name="publish_schedule")
