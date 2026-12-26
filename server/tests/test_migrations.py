"""The migrations must produce exactly the schema the models describe."""

import os

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text

from app.database import Base
from app.migrate import (
    BASELINE,
    UnknownSchemaError,
    _config,
    reset_database,
    upgrade_database,
)


def empty_postgres(engine):
    """conftest has already made its tables in this same database."""
    if engine.dialect.name == "postgresql":
        with engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))


@pytest.fixture
def engine(tmp_path):
    """SQLite by default; set TEST_POSTGRES_URL to an empty database to use that."""
    url = os.getenv("TEST_POSTGRES_URL") or f"sqlite:///{tmp_path}/test.db"
    engine = create_engine(url)
    empty_postgres(engine)
    yield engine
    empty_postgres(engine)
    engine.dispose()


def make_pre_migration_database(engine):
    """What create_all left behind: the baseline's tables and no version."""
    with engine.begin() as connection:
        command.upgrade(_config(connection), BASELINE)
        connection.execute(text("DROP TABLE alembic_version"))


def add_user(engine, email="kept@example.com"):
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO users (email, created_at) VALUES (:email, '2026-01-01')"),
            {"email": email},
        )


def emails(engine):
    with engine.connect() as connection:
        return list(connection.execute(text("SELECT email FROM users")).scalars())


def test_migrated_schema_matches_the_models(engine):
    upgrade_database(engine)
    with engine.connect() as connection:
        context = MigrationContext.configure(connection, opts={"compare_type": True})
        # A difference here means a model changed without a migration:
        # run `alembic revision --autogenerate -m "..."`.
        assert compare_metadata(context, Base.metadata) == []


def test_upgrading_twice_keeps_data(engine):
    upgrade_database(engine)
    add_user(engine)
    upgrade_database(engine)
    assert emails(engine) == ["kept@example.com"]


def test_a_database_from_before_migrations_is_adopted_with_its_data(engine):
    make_pre_migration_database(engine)
    add_user(engine)

    upgrade_database(engine)

    assert emails(engine) == ["kept@example.com"]
    assert "alembic_version" in inspect(engine).get_table_names()


def test_an_older_schema_is_refused_and_left_alone(engine):
    make_pre_migration_database(engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE trips DROP COLUMN is_recurring"))

    with pytest.raises(UnknownSchemaError, match=r"trips\.is_recurring.*--reset"):
        upgrade_database(engine)
    assert "alembic_version" not in inspect(engine).get_table_names()


def test_reset_rebuilds_an_empty_database(engine):
    upgrade_database(engine)
    add_user(engine)
    reset_database(engine)
    assert emails(engine) == []


def test_downgrade_then_upgrade_round_trips(engine):
    upgrade_database(engine)
    with engine.begin() as connection:
        command.downgrade(_config(connection), "base")
    assert set(inspect(engine).get_table_names()) <= {"alembic_version"}
    upgrade_database(engine)
