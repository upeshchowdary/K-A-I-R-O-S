# KAIROS (FarmMargin)

A farmer decision app for Andhra Pradesh: weather, fields, maps, mandi prices, money, inputs, schemes, and an assistant that can be typed to or called.

| Part | Where | Run |
|---|---|---|
| Site | `frontend/` | `pnpm install`, `pnpm build`, `pnpm start`, then http://localhost:3500 |
| Voice (optional) | `voice/` | `voice/.venv/Scripts/python.exe voice/start.py --workers-only` |
| Backend (optional) | branch `feat/farmmargin-backend` | `frontend/scripts/backend/local.py up`, needs Docker; see `frontend/INTEGRATION.md` |

The rest of this page is about the backend foundation in `src/`, which also reads the government price report for the site.

---

# AVIO FarmMargin AI — Backend Foundation

**Status:** Stage 01 Foundation (`P00` inventory, `P01` engineering harness, and bounded `P02` bootstrap only when `P01` gate passes).  
**Important:** This repository does **not** yet implement `F01–F11`, `C01–C10`, domain schemas, authentication, ML models, RAG/LangGraph/MCP, or live AVIO/provider integrations.

## Authority & Documentation

- [AGENTS.md](AGENTS.md) — Short operating rules and context recovery sequence
- [docs/MASTER_SPEC.md](docs/MASTER_SPEC.md) — Canonical v1.0 specification (preserved byte-for-byte; SHA-256 `1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932`)
- [docs/requirements.csv](docs/requirements.csv) — Machine-readable traceability matrix
- [docs/features/](docs/features/) — Requirement contracts for `F01`–`F11` (`NOT_STARTED`)
- [docs/adr/](docs/adr/) — Architectural Decision Records (`0001`–`0004`)
- [docs/architecture/foundation-inventory.md](docs/architecture/foundation-inventory.md) — Baseline inventory and `TaskSpec` definitions
- [docs/architecture/source-access-inventory.md](docs/architecture/source-access-inventory.md) — External source & access checklist
- [.agent/HANDOFF.md](.agent/HANDOFF.md) — Current handoff state for Codex

## Quickstart (Local Foundation)

Requires **Python 3.12** (`>=3.12,<3.13`) and **uv**. Local DB/cache integration additionally requires **Docker Engine / Docker Compose** running.

```powershell
# Windows (cross-platform Python runner, no GNU make required)
uv run python scripts/doctor.py --profile local
uv sync --locked
uv run python scripts/task.py lint
uv run python scripts/task.py test
uv run python scripts/task.py verify
```

On Linux/WSL2/hosts with GNU `make`:

```bash
make doctor
make setup
make lint
make test
make verify
```

See [docs/architecture/foundation-report.md](docs/architecture/foundation-report.md) (generated at `AG10`) and `.agent/BLOCKERS.md` for current infrastructure and scanner availability.
