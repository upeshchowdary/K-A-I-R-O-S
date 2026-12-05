.PHONY: doctor setup infra-up lint test test-integration audit verify api migrate seed-demo worker scheduler eval bench

UV ?= uv

doctor:
	$(UV) run python scripts/task.py doctor

setup:
	$(UV) sync --locked

infra-up:
	$(UV) run python scripts/task.py infra-up

lint:
	$(UV) run python scripts/task.py lint

test:
	$(UV) run python scripts/task.py test

test-integration:
	$(UV) run python scripts/task.py test-integration

audit:
	$(UV) run python scripts/task.py audit

verify:
	$(UV) run python scripts/task.py verify

api:
	$(UV) run python scripts/task.py api

migrate seed-demo worker scheduler eval bench:
	$(UV) run python scripts/task.py $@
