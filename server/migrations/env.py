"""Alembic environment: runs migrations against the app's own database."""

from alembic import context

from app import models  # noqa: F401  (registers every table on Base.metadata)
from app.database import Base, engine


def run(connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        # SQLite cannot ALTER most things in place; batch mode rebuilds the
        # table instead. It is a no-op on Postgres.
        render_as_batch=True,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


# app/migrate.py passes its open connection in; the command line does not.
existing = context.config.attributes.get("connection")
if existing is not None:
    run(existing)
else:
    with engine.connect() as connection:
        run(connection)
        connection.commit()
