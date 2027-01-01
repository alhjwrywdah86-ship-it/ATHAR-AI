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
            if "quota_date" not in cols:
                batch.add_column(sa.Column("quota_date", sa.String(length=10), nullable=True))
            if "ck_sched_status" in checks:
                batch.drop_constraint("ck_sched_status", type_="check")
            if "ck_sched_recurrence" in checks:
                batch.drop_constraint("ck_sched_recurrence", type_="check")
            batch.create_check_constraint(
                "ck_sched_status",
                "status IN ('pending', 'processing', 'published', 'failed', 'cancelled', 'uncertain')",
            )
            batch.create_check_constraint(
                "ck_sched_recurrence",
                "recurrence_rule IN ('once', 'daily', 'weekly', 'fajr_adhkar', 'morning_adhkar', 'evening_adhkar', 'friday_special')",
            )

    inspector = inspect(bind)
    tables = set(inspector.get_table_names())
    if "meta_user_connections" not in tables:
        op.create_table(
            "meta_user_connections",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("owner_user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("meta_user_id", sa.String(length=128), nullable=False),
            sa.Column("meta_user_name", sa.String(length=180), nullable=False, server_default=""),
            sa.Column("encrypted_user_access_token", sa.Text(), nullable=False),
            sa.Column("token_expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("granted_scopes", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("owner_user_id", name="uq_meta_connection_owner"),
        )
        op.create_index("ix_meta_user_connections_owner_user_id", "meta_user_connections", ["owner_user_id"])
    if "meta_oauth_states" not in tables:
        op.create_table(
            "meta_oauth_states",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("state_hash", sa.String(length=64), nullable=False, unique=True),
            sa.Column("owner_user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_meta_oauth_states_state_hash", "meta_oauth_states", ["state_hash"])
        op.create_index("ix_meta_oauth_states_owner_user_id", "meta_oauth_states", ["owner_user_id"])

    if "publish_quotas" not in tables:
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
    if "meta_oauth_states" in tables:
        op.drop_index("ix_meta_oauth_states_owner_user_id", table_name="meta_oauth_states")
        op.drop_index("ix_meta_oauth_states_state_hash", table_name="meta_oauth_states")
        op.drop_table("meta_oauth_states")
    if "meta_user_connections" in tables:
        op.drop_index("ix_meta_user_connections_owner_user_id", table_name="meta_user_connections")
        op.drop_table("meta_user_connections")
    if "publish_quotas" in tables:
        op.drop_index("ix_publish_quotas_workspace_id", table_name="publish_quotas")
        op.drop_table("publish_quotas")
    if "publish_schedule" in tables:
        cols = {c["name"] for c in inspect(bind).get_columns("publish_schedule")}
        checks = {c.get("name") for c in inspect(bind).get_check_constraints("publish_schedule")}
        with op.batch_alter_table("publish_schedule") as batch:
            if "ck_sched_status" in checks:
                batch.drop_constraint("ck_sched_status", type_="check")
            if "ck_sched_recurrence" in checks:
                batch.drop_constraint("ck_sched_recurrence", type_="check")
            batch.create_check_constraint(
                "ck_sched_status",
                "status IN ('pending', 'processing', 'published', 'failed', 'cancelled')",
            )
            batch.create_check_constraint(
                "ck_sched_recurrence",
                "recurrence_rule IN ('once', 'daily', 'weekly', 'fajr_adhkar', 'morning_adhkar', 'evening_adhkar', 'friday_special')",
            )
            if "quota_date" in cols:
                batch.drop_column("quota_date")
            if "processing_started_at" in cols:
                batch.drop_column("processing_started_at")
    if "workspaces" in tables:
        cols = {c["name"] for c in inspect(bind).get_columns("workspaces")}
        with op.batch_alter_table("workspaces") as batch:
            if "contact_email" in cols:
                batch.drop_column("contact_email")
            if "deceased_name" in cols:
                batch.drop_column("deceased_name")
