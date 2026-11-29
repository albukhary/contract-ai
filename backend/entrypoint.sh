#!/bin/sh
set -e
# Apply database migrations, then start the API.
alembic upgrade head
exec "$@"
