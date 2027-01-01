"""Durable publish attempts and workspace/day quota reservations."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "20270101_0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())

    if "workspaces" in tables:
        cols = {c["name"] for c in inspector.get_columns("workspaces")}
        with op.batch_alter_table("workspaces") as batch:
            if "deceased_name" not in cols:
                batch.add_column(sa.Column("deceased_name", sa.String(length=180), nullable=False, server_default=""))
            if "contact_email" not in cols:
                batch.add_column(sa.Column("contact_email", sa.String(length=255), nullable=False, server_default=""))

    if "publish_schedule" in tables:
        cols = {c["name"] for c in inspector.get_columns("publish_schedule")}
        checks = {c.get("name") for c in inspector.get_check_constraints("publish_schedule")}
        with op.batch_alter_table("publish_schedule") as batch:
            if "processing_started_at" not in cols:
                batch.add_column(sa.Column("processing_started_at", sa.DateTime(timezone=True), nullable=True))
            if "ck_sched_status" in checks:
                batch.drop_constraint("ck_sched_status", type_="check")
            batch.create_check_constraint(
                "ck_sched_status",
                "status IN ('pending', 'processing', 'published', 'failed', 'cancelled', 'uncertain')",
            )

    inspector = inspect(bind)
    if "publish_quotas" not in set(inspector.get_table_names()):
        op.create_table(
            "publish_quotas",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("workspace_id", sa.String(length=36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
            sa.Column("quota_date", sa.String(length=10), nullable=False),
            sa.Column("reserved_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("workspace_id", "quota_date", name="uq_publish_quota_workspace_date"),
        )
        op.create_index("ix_publish_quotas_workspace_id", "publish_quotas", ["workspace_id"])


def downgrade():
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    if "publish_quotas" in tables:
        op.drop_index("ix_publish_quotas_workspace_id", table_name="publish_quotas")
        op.drop_table("publish_quotas")
    if "publish_schedule" in tables:
        cols = {c["name"] for c in inspect(bind).get_columns("publish_schedule")}
        checks = {c.get("name") for c in inspect(bind).get_check_constraints("publish_schedule")}
        with op.batch_alter_table("publish_schedule") as batch:
            if "ck_sched_status" in checks:
                batch.drop_constraint("ck_sched_status", type_="check")
            batch.create_check_constraint(
                "ck_sched_status",
                "status IN ('pending', 'processing', 'published', 'failed', 'cancelled')",
            )
            if "processing_started_at" in cols:
                batch.drop_column("processing_started_at")
    if "workspaces" in tables:
        cols = {c["name"] for c in inspect(bind).get_columns("workspaces")}
        with op.batch_alter_table("workspaces") as batch:
            if "contact_email" in cols:
                batch.drop_column("contact_email")
            if "deceased_name" in cols:
                batch.drop_column("deceased_name")
