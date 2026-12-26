"""Brings the database schema up to date, at startup and when seeding."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, Engine, create_engine, inspect, text

from app import models  # noqa: F401  (registers every table on Base.metadata)
from app.database import Base

BASELINE = "0001"
_SERVER_DIR = Path(__file__).resolve().parent.parent


class UnknownSchemaError(RuntimeError):
    """The database predates migrations and does not match the baseline."""


def _config(connection: Connection) -> Config:
    config = Config()
    config.set_main_option("script_location", str(_SERVER_DIR / "migrations"))
    config.attributes["connection"] = connection
    return config


def _columns(connection: Connection) -> set[str]:
    inspector = inspect(connection)
    return {
        f"{table}.{column['name']}"
        for table in inspector.get_table_names()
        for column in inspector.get_columns(table)
    }


def _missing_from_baseline(connection: Connection) -> list[str]:
    """Columns the first migration creates that this database lacks.

    Compared with the baseline itself, not the current models: those move on
    with every later migration, and the upgrade that follows adds the rest.
    """
    with create_engine("sqlite://").begin() as scratch:
        command.upgrade(_config(scratch), BASELINE)
        expected = _columns(scratch)
    expected.discard("alembic_version.version_num")
    return sorted(expected - _columns(connection))


def upgrade_database(engine: Engine) -> None:
    """Apply every pending migration.

    A database created before migrations existed already has the baseline's
    tables, so it is marked as being at the baseline instead of having them
    created again. That is only safe if it really has them all.
    """
    with engine.begin() as connection:
        tables = set(inspect(connection).get_table_names())
        config = _config(connection)

        if tables & set(Base.metadata.tables) and "alembic_version" not in tables:
            missing = _missing_from_baseline(connection)
            if missing:
                raise UnknownSchemaError(
                    "This database is older than the first migration and is "
                    f"missing: {', '.join(missing)}. If its data does not matter, "
                    "rebuild it with `python seed_demo.py --reset`."
                )
            command.stamp(config, BASELINE)

        command.upgrade(config, "head")


def reset_database(engine: Engine) -> None:
    """Drop everything, then rebuild from the migrations."""
    with engine.begin() as connection:
        Base.metadata.drop_all(bind=connection)
        connection.execute(text("DROP TABLE IF EXISTS alembic_version"))
    upgrade_database(engine)
