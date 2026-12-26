"""baseline

Revision ID: 0001
Revises:
Create Date: 2026-12-26 06:16:26.535370
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0001'
down_revision = None
branch_labels = None
depends_on = None

# Shared by geofence_triggers and geofence_events. Postgres enum types are
# created once and by name, so this is created explicitly, not by each table.
geofence_trigger_type = sa.Enum("ENTER", "EXIT", name="geofencetriggertype").with_variant(
    postgresql.ENUM("ENTER", "EXIT", name="geofencetriggertype", create_type=False),
    "postgresql",
)


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        postgresql.ENUM("ENTER", "EXIT", name="geofencetriggertype").create(op.get_bind())

    op.create_table('login_tokens',
    sa.Column('token', sa.String(), nullable=False),
    sa.Column('email', sa.String(), nullable=False),
    sa.Column('expires_at', sa.DateTime(), nullable=False),
    sa.Column('consumed', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('token', name=op.f('pk_login_tokens'))
    )
    with op.batch_alter_table('login_tokens') as batch_op:
        batch_op.create_index(batch_op.f('ix_login_tokens_email'), ['email'], unique=False)

    op.create_table('users',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('email', sa.String(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_users'))
    )
    with op.batch_alter_table('users') as batch_op:
        batch_op.create_index(batch_op.f('ix_users_email'), ['email'], unique=True)

    op.create_table('sessions',
    sa.Column('token', sa.String(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_sessions_user_id_users')),
    sa.PrimaryKeyConstraint('token', name=op.f('pk_sessions'))
    )
    with op.batch_alter_table('sessions') as batch_op:
        batch_op.create_index(batch_op.f('ix_sessions_user_id'), ['user_id'], unique=False)

    op.create_table('trips',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('latitude', sa.Float(), nullable=True),
    sa.Column('longitude', sa.Float(), nullable=True),
    sa.Column('location_name', sa.String(), nullable=True),
    sa.Column('trip_type', sa.Enum('COMMUTE', 'DAY_TRIP', 'OVERNIGHT', 'BUSINESS', 'FLIGHT', 'OTHER', name='triptype'), nullable=True),
    sa.Column('template_applied', sa.Boolean(), nullable=False),
    sa.Column('is_recurring', sa.Boolean(), nullable=False),
    sa.Column('checklist_reset_on', sa.String(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_trips_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_trips'))
    )
    with op.batch_alter_table('trips') as batch_op:
        batch_op.create_index(batch_op.f('ix_trips_user_id'), ['user_id'], unique=False)

    op.create_table('geofence_triggers',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('label', sa.String(), nullable=False),
    sa.Column('latitude', sa.Float(), nullable=False),
    sa.Column('longitude', sa.Float(), nullable=False),
    sa.Column('radius_meters', sa.Float(), nullable=False),
    sa.Column('trigger_type', geofence_trigger_type, nullable=False),
    sa.Column('notification_message', sa.String(), nullable=False),
    sa.Column('is_active', sa.Boolean(), nullable=False),
    sa.Column('trip_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['trip_id'], ['trips.id'], name=op.f('fk_geofence_triggers_trip_id_trips')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_geofence_triggers_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_geofence_triggers'))
    )
    with op.batch_alter_table('geofence_triggers') as batch_op:
        batch_op.create_index(batch_op.f('ix_geofence_triggers_user_id'), ['user_id'], unique=False)

    op.create_table('inventory_items',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('category', sa.Enum('ELECTRONICS', 'DOCUMENTS', 'WEATHER_GEAR', 'OTHER', name='inventorycategory'), nullable=False),
    sa.Column('quantity', sa.Integer(), nullable=False),
    sa.Column('is_packed', sa.Boolean(), nullable=False),
    sa.Column('trip_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['trip_id'], ['trips.id'], name=op.f('fk_inventory_items_trip_id_trips')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_inventory_items_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_inventory_items'))
    )
    with op.batch_alter_table('inventory_items') as batch_op:
        batch_op.create_index(batch_op.f('ix_inventory_items_user_id'), ['user_id'], unique=False)

    op.create_table('saved_destinations',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('label', sa.String(), nullable=False),
    sa.Column('latitude', sa.Float(), nullable=False),
    sa.Column('longitude', sa.Float(), nullable=False),
    sa.Column('trip_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['trip_id'], ['trips.id'], name=op.f('fk_saved_destinations_trip_id_trips')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_saved_destinations_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_saved_destinations'))
    )
    with op.batch_alter_table('saved_destinations') as batch_op:
        batch_op.create_index(batch_op.f('ix_saved_destinations_user_id'), ['user_id'], unique=False)

    op.create_table('checklist_items',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('label', sa.String(), nullable=False),
    sa.Column('category', sa.Enum('WEATHER', 'ROUTINE', 'DOCUMENTS', 'OTHER', name='checklistcategory'), nullable=False),
    sa.Column('is_checked', sa.Boolean(), nullable=False),
    sa.Column('is_weather_triggered', sa.Boolean(), nullable=False),
    sa.Column('weather_condition', sa.Enum('RAIN', 'SNOW', 'EXTREME_HEAT', 'EXTREME_COLD', 'WIND', 'CLEAR', name='checklistweathercondition'), nullable=True),
    sa.Column('sort_order', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('inventory_item_id', sa.Integer(), nullable=True),
    sa.Column('trip_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['inventory_item_id'], ['inventory_items.id'], name=op.f('fk_checklist_items_inventory_item_id_inventory_items')),
    sa.ForeignKeyConstraint(['trip_id'], ['trips.id'], name=op.f('fk_checklist_items_trip_id_trips')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_checklist_items_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_checklist_items'))
    )
    with op.batch_alter_table('checklist_items') as batch_op:
        batch_op.create_index(batch_op.f('ix_checklist_items_user_id'), ['user_id'], unique=False)

    op.create_table('geofence_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('trigger_id', sa.Integer(), nullable=False),
    sa.Column('direction', geofence_trigger_type, nullable=False),
    sa.Column('fired_at', sa.DateTime(), nullable=False),
    sa.Column('trip_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['trigger_id'], ['geofence_triggers.id'], name=op.f('fk_geofence_events_trigger_id_geofence_triggers')),
    sa.ForeignKeyConstraint(['trip_id'], ['trips.id'], name=op.f('fk_geofence_events_trip_id_trips')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_geofence_events_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_geofence_events'))
    )
    with op.batch_alter_table('geofence_events') as batch_op:
        batch_op.create_index(batch_op.f('ix_geofence_events_user_id'), ['user_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('geofence_events') as batch_op:
        batch_op.drop_index(batch_op.f('ix_geofence_events_user_id'))

    op.drop_table('geofence_events')
    with op.batch_alter_table('checklist_items') as batch_op:
        batch_op.drop_index(batch_op.f('ix_checklist_items_user_id'))

    op.drop_table('checklist_items')
    with op.batch_alter_table('saved_destinations') as batch_op:
        batch_op.drop_index(batch_op.f('ix_saved_destinations_user_id'))

    op.drop_table('saved_destinations')
    with op.batch_alter_table('inventory_items') as batch_op:
        batch_op.drop_index(batch_op.f('ix_inventory_items_user_id'))

    op.drop_table('inventory_items')
    with op.batch_alter_table('geofence_triggers') as batch_op:
        batch_op.drop_index(batch_op.f('ix_geofence_triggers_user_id'))

    op.drop_table('geofence_triggers')
    with op.batch_alter_table('trips') as batch_op:
        batch_op.drop_index(batch_op.f('ix_trips_user_id'))

    op.drop_table('trips')
    with op.batch_alter_table('sessions') as batch_op:
        batch_op.drop_index(batch_op.f('ix_sessions_user_id'))

    op.drop_table('sessions')
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_index(batch_op.f('ix_users_email'))

    op.drop_table('users')
    with op.batch_alter_table('login_tokens') as batch_op:
        batch_op.drop_index(batch_op.f('ix_login_tokens_email'))

    op.drop_table('login_tokens')

    # Dropping a table leaves its Postgres enum types behind.
    if op.get_bind().dialect.name == "postgresql":
        for name in (
            "checklistcategory",
            "checklistweathercondition",
            "geofencetriggertype",
            "inventorycategory",
            "triptype",
        ):
            op.execute(f"DROP TYPE {name}")
