# Contract Intelligence AI

AI contract assistant for a construction / EPC / procurement company working under the laws of the
Republic of Uzbekistan. It drafts and reviews contracts from the represented party's side, finds legal and
commercial risks, proposes alternative wording, and supports negotiation, claims and legal research in
Russian, English and Uzbek.

It only makes recommendations. Authorized people approve every AI review, and every action is recorded in an
audit log.

## Repository layout

```
.
├── backend/              FastAPI app (Python 3.12)
│   ├── app/              API, models, Claude integration, prompts
│   ├── migrations/       Alembic database migrations
│   └── entrypoint.sh     runs `alembic upgrade head`, then the API
├── frontend/             React + TypeScript SPA, served by nginx in its container
├── deploy/               reference config for the host nginx
├── scripts/              backup.sh / restore.sh
├── docker-compose.yml
└── .env.example
```

## Quick start (local)

```bash
cp .env.example .env
# set ANTHROPIC_API_KEY, and generate the two required secrets:
#   JWT_SECRET=$(openssl rand -hex 32)   POSTGRES_PASSWORD=$(openssl rand -hex 24)
docker compose up -d --build
```

Open http://localhost:8080 and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`. This admin user is
created on the first start only. Change the password and create users for your team under **Users**.

## Deploying to a server (behind an existing nginx)

The stack publishes a single port, bound to `127.0.0.1:${APP_PORT}` (default 8080), so it is reachable only
from the host. Your host nginx handles the domain and TLS and proxies to it.

```bash
git clone <repo> /srv/contract-reviewer && cd /srv/contract-reviewer
cp .env.example .env && nano .env       # API key, JWT_SECRET, POSTGRES_PASSWORD, ADMIN_*
docker compose up -d --build
```

**Host nginx.** `deploy/nginx-host.conf.example` is a reference config. Two settings are required:

- `proxy_buffering off` with `proxy_read_timeout 900s`. AI answers are streamed, and reviews can take
  minutes.
- `client_max_body_size` of at least `MAX_UPLOAD_MB`.

Send `X-Forwarded-For` (`$proxy_add_x_forwarded_for`) so the audit log records real client IPs. Login is
rate-limited per client IP (10 attempts per minute).

**Updating:**

```bash
git pull
docker compose up -d --build            # migrations run automatically on backend start
```

If port 8080 is taken on the server, set `APP_PORT` in `.env` and point nginx at the new port.

## Database migrations (Alembic)

The schema is managed by Alembic. `backend/entrypoint.sh` runs `alembic upgrade head` on every backend
start; when the schema is already current, nothing happens.

After changing `backend/app/models.py`, generate a migration against the running database:

```bash
docker compose up -d db
docker compose run --rm --no-deps -v "$PWD/backend:/app" --entrypoint alembic backend \
  revision --autogenerate -m "describe the change"
```

Review the generated file in `backend/migrations/versions/` (autogenerate does not detect every change, such
as renames). Commit it, then rebuild. Other useful commands:

```bash
docker compose exec backend alembic current      # applied revision
docker compose exec backend alembic history
docker compose exec backend alembic check        # fails if models and migrations differ
docker compose exec backend alembic downgrade -1 # roll back one migration
```

## Backups

```bash
scripts/backup.sh                 # → backups/db-<ts>.dump + backups/uploads-<ts>.tar.gz, keeps the last 14
scripts/restore.sh backups/db-<ts>.dump backups/uploads-<ts>.tar.gz   # asks for confirmation
```

Schedule it with cron, for example `30 2 * * * cd /srv/contract-reviewer && scripts/backup.sh >> backups/backup.log 2>&1`,
and copy `backups/` off the server. It contains confidential contracts, so it is git-ignored. Store it
encrypted.

Stop the stack with `docker compose down`. Data lives in the `pgdata` and `uploads` volumes.
`docker compose down -v` deletes it permanently.

## Architecture

```
browser ──► host nginx (TLS) ──► frontend (nginx, 127.0.0.1:8080) ──/api──► backend (FastAPI :8000) ──► Claude API
              React SPA                          │
                                                 ├── PostgreSQL (contracts, reviews, KB, chats, audit)
                                                 └── /data/uploads volume (original files)
```

| Service    | Tech                                    | Notes                                              |
| ---------- | --------------------------------------- | -------------------------------------------------- |
| `frontend` | React + TypeScript (Vite), nginx        | Serves the SPA and proxies `/api`; SSE streaming is not buffered |
| `backend`  | Python 3.12, FastAPI, SQLAlchemy        | Auth (JWT), RBAC, text extraction, Claude integration |
| `db`       | PostgreSQL 16                           | Schema managed by Alembic migrations               |

## How the brief maps to the app

| Brief                                    | In the app                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| Master system instructions               | `backend/app/prompts.py` → `MASTER_INSTRUCTIONS`                            |
| 5-document Knowledge Base                | **Knowledge Base** page: Policy, Templates, Clause Library, Precedents, Glossary. *Approved* = company standard, *draft* = reference only, *obsolete* = excluded from AI context |
| Review methodology, sections A–H         | **Run AI review** on a contract. Returns structured JSON (`review_schema.py`), shown as a report you can export to DOCX |
| Decision / risk / final classifications  | Enforced as enums in the review schema                                     |
| 38-item checklist                        | In the instructions; each finding is tagged with its checklist area (feeds analytics) |
| No invented legal references             | Every legal basis item is tagged `FROM_KNOWLEDGE_BASE`, `FROM_PROVIDED_DOCUMENTS` or `REQUIRES_VERIFICATION`. `/LEGAL` with *Web research* searches only official domains (`LEGAL_RESEARCH_DOMAINS`, default lex.uz, gov.uz, minjust.uz, soliq.uz) and lists the sources it cites |
| 12 commands (`/DRAFT` … `/CHECK`)        | Command chips in **AI Assistant**; each one adds a task template           |
| Represent either party (8 positions)     | Set per contract, per review and per conversation                          |
| RU / EN / UZ                             | Answer language set per conversation and per review; documents in any of the three |
| Contract analytics                       | **Dashboard**: risk distribution, most frequent risk areas, most often missing provisions |
| Human approval and governance            | Approvers approve or reject AI recommendations. Roles: admin / approver / lawyer / viewer. Full audit log |

### Roles

| Role     | Can                                                                                      |
| -------- | ---------------------------------------------------------------------------------------- |
| viewer   | Read contracts, reviews and the knowledge base                                           |
| lawyer   | Plus: manage contracts and documents, run AI reviews and chats, draft KB documents        |
| approver | Plus: approve or reject AI reviews, approve or delete KB documents                        |
| admin    | Plus: users, audit log, deleting contracts and reviews                                    |

## Documents

Accepted files: DOCX (paragraphs and tables, in document order), PDF and TXT/MD. If a PDF has no text layer
(a scan), the app sends the PDF itself to Claude, which reads the pages directly. Legacy `.doc` files are
rejected; save them as `.docx` first.

## Claude settings (`.env`)

| Variable                  | Default           | Meaning                                                     |
| ------------------------- | ----------------- | ----------------------------------------------------------- |
| `CLAUDE_MODEL`            | `claude-opus-5-5` | Model used for every AI call                                |
| `CLAUDE_EFFORT`           | `high`            | `low`…`max`. Higher is more thorough but slower and uses more tokens |
| `CLAUDE_MAX_TOKENS`       | `64000`           | Output limit per response (all calls are streamed)          |
| `ENABLE_REFUSAL_FALLBACK` | `true`            | If the model declines a request, Anthropic re-runs it on its recommended fallback model |
| `LEGAL_RESEARCH_DOMAINS`  | lex.uz,…          | The only domains web research may search                    |

Prompt caching is on. The instructions and knowledge base are cached, and so is the conversation history in
chats, so follow-up questions about the same long contract cost much less.

## Recommended first steps (brief section 14)

1. Write the **Company Contracting Policy** (KB → 01) and mark it *approved*.
2. Upload three real documents to the knowledge base: a **good contract** (02 Templates), a **problematic
   contract with legal comments** (04 Precedents) and your **standard subcontract** (02 Templates).
3. Build the **Clause Library** (03): preferred position, fallback and unacceptable terms for each key clause.
4. Run the eight acceptance scenarios from brief section 12 on historical contracts and compare the results
   with your legal department's decisions.

## Local development without Docker

```bash
# backend (needs PostgreSQL; set DATABASE_URL and JWT_SECRET in backend/.env)
cd backend && pip install -r requirements.txt && alembic upgrade head && uvicorn app.main:app --reload
# frontend (proxies /api to :8000)
cd frontend && npm install && npm run dev
```

## Security notes

- The backend refuses to start without a `JWT_SECRET` of at least 32 characters. Compose refuses to start
  without `POSTGRES_PASSWORD`.
- The database and backend are not published on any host port. Only the frontend is, on localhost.
- The container nginx sends security headers (`nosniff`, `SAMEORIGIN`, a referrer policy). Add HSTS on the
  host nginx, as in the example config.
- Container logs are rotated (10 MB × 5 files per service).
- Contract text is sent to the Claude API for processing. Check this against your data-protection policy.
