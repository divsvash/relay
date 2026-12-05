# Relay Backend — Engineering Founder Discovery & Outreach

Single-service Node.js/TypeScript backend for Relay: a single-user-first tool that helps
software engineers discover relevant founders at Indian startups and run evidence-grounded
cold outreach. No paid APIs, no LLM keys, no Redis/Kafka/vector DB.

Full endpoint documentation: [`docs/API.md`](docs/API.md).

## Quick start

```bash
npm install
cp .env.example .env        # adjust as needed (Windows: copy .env.example .env)
npm run db:migrate
npm run import:data -- path/to/instinct-dataset.json   # real research dataset (see below)
npm run web:build           # build the frontend into frontend/dist
npm run build && npm start  # backend serves API + frontend at http://localhost:3000
```

For frontend development with hot reload, run the backend (`npm run dev`) and
the Vite dev server (`npm run web:dev`, http://localhost:5173) in two terminals;
Vite proxies `/api` to the backend. See the Frontend section below.

> **Demonstration database:** populate it only via `import:data` with the real
> Instinct dataset. `npm run db:seed` imports **fictional** sample data
> (`data/seed.json`, sources on `example.com`) and must not be used for the
> final demonstration database.

### Required commands

| Command | Purpose |
|---|---|
| `npm run dev` | Run in watch mode (tsx) |
| `npm run build` | Type-check (strict TS) and compile to `dist/` |
| `npm start` | Run the compiled build |
| `npm run test` | Vitest suite (temporary SQLite databases) |
| `npm run db:migrate` | Apply Drizzle migrations to `DATABASE_PATH` |
| `npm run db:seed` | Import fictional `data/seed.json` + sample profile (idempotent; **not** for the demo DB) |
| `npm run import:data -- path/to/data.json` | Import startups/founders/sources (see below) |

## Configuration

Copy `.env.example` to `.env`. Key variables: `PORT`, `HOST`, `LOG_LEVEL`,
`DATABASE_PATH` (SQLite file, directory auto-created), `CORS_ORIGIN` (comma-separated),
`MATCH_WEIGHTS` (optional JSON overrides for matching weights).

Test email (the **only** permitted outbound email; see safety note):
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `TEST_EMAIL`.

**Safety:** this service never sends email to real founders. When SMTP is configured, the
only accepted recipient is the server-side `TEST_EMAIL`; anything else is rejected with
403 before sending. Without SMTP configuration, test-send returns 503 and the draft is
retained. SMTP credentials are never exposed to clients.

## Importing real data

```bash
npm run import:data -- path/to/data.json
```

Both the flat shape below and the nested Instinct shape are accepted. In the
nested shape each startup carries its founders, explicit `null` optionals are
normalised at the import boundary, and array-valued `experience`/`education`
are preserved (joined into the existing text columns). The source data file
itself is never modified.

Nested shape (Instinct dataset):

```json
{
  "startups": [
    { "name": "Acme", "domain": "acme.example", "industry": "Fintech", "stage": "seed",
      "sources": [{ "url": "https://…" }],
      "founders": [
        { "name": "Priya Nair", "email": null, "linkedin_url": null,
          "email_status": "unknown",
          "experience": ["…", "…"], "education": ["…"],
          "skills": ["TypeScript"],
          "sources": [{ "url": "https://…" }] }
      ] }
  ]
}
```

Flat input shape:

```json
{
  "startups": [
    { "name": "Acme", "domain": "acme.example",
      "description": "...", "industry": "Fintech", "stage": "seed",
      "headquarters": "Bangalore", "locations": ["Bangalore"],
      "technologies": ["TypeScript", "Node.js"],
      "sources": [{ "url": "https://…", "title": "…", "publisher": "…", "source_type": "company_profile" }] }
  ],
  "founders": [
    { "name": "Priya Nair", "linkedin_url": "https://www.linkedin.com/in/…",
      "email_status": "publicly_published",
      "primary_startup_domain": "acme.example", "skills": ["TypeScript"],
      "sources": [{ "url": "https://…" }] }
  ]
}
```

Behaviour:

- Every record is Zod-validated and applied in its own transaction; bad records are
  reported and skipped without corrupting the rest of the import (partial failures).
- Nested founders are associated with their parent startup **by domain** during
  normalization. Upserts use stable keys: normalized startup **domain** (else
  slug/name) and normalized founder **LinkedIn URL** (else email, else
  name+startup — this keeps imports idempotent when LinkedIn/email are null).
  Re-importing the same file is a no-op (`skipped`); changing a field counts
  as `updated`.
- Explicit `null` optional fields (email, LinkedIn, strings, lists) are stored
  as `NULL`/absent and never overwrite existing values. `null` emails stay
  `null` with `email_status: unknown` — the importer never infers or upgrades
  an email address, and a missing email cannot carry an
  inferred/verified status.
- Array-valued `experience`/`education` are preserved by joining entries into
  the existing text columns (object entries as `key: value` pairs), so no
  information is lost and the matching engine can still tokenize founder text.
  Sources may be objects or bare URL strings (`sources`, `source_urls`,
  `source_url`); they are upserted by URL and linked via `startup_sources` /
  `founder_sources`. Standalone links can be supplied as top-level
  `startup_sources` / `founder_sources` arrays.
- The import report (CLI output and the `importData` result) contains
  `inserted/updated/skipped/failed` for startups, founders and sources, plus
  `unresolved_startup_references` (founders whose startup could not be
  resolved) and `missing_founder_sources` (imported founders with no linked
  founder-level source). The CLI exits non-zero if any record failed
  (successful records remain committed).
- Founder `email_status` is one of `unknown`, `publicly_published`, `pattern_inferred`,
  `verified`, `invalid`. An inferred address is never treated as verified.

## Frontend

The frontend lives in `frontend/` (React + Vite + TypeScript, `react-router-dom`,
`lucide-react` icons — no other UI dependencies). It is a thin client over the
API above: a centralized typed client (`frontend/src/lib/api.ts`), no mock data,
and every mutation refreshes from the server.

Pages: Overview (`/`, live dashboard metrics + getting-started states),
Profile (`/profile`, PDF resume upload with progress and an extraction-review
step before saving), Discover (`/discover`, search/filter/sort/pagination with
score + evidence coverage on every result), Founder detail (`/founders/:id`,
match dimensions, source trail, explicit “Contact details unavailable” states,
evidence-grounded draft generation with insufficient-evidence handling), Drafts
(`/drafts`, editor with evidence panel, Generated → Edited → Approved →
Test-sent workflow; test-send never takes a founder recipient), Outreach
(`/outreach`, four-stage pipeline with history and notes), Meetings
(`/meetings`, upcoming/past split, create/edit).

Run it:

```bash
# Development (two terminals)
npm run dev         # backend on :3000
npm run web:dev     # Vite on :5173 with /api proxy to the backend

# Production (single service)
npm run web:build   # -> frontend/dist
npm run build && npm start   # backend serves the built frontend at :3000
```

API base URL is configurable with `VITE_API_BASE_URL` (see
`frontend/.env.example`); by default the app uses same-origin `/api` paths.
When the database is empty (fresh migrate, before importing the dataset) every
page renders an honest empty state — no placeholder records are shown.

## Architecture

```
src/
  server.ts              entrypoint (dotenv + listen)
  app.ts                 buildApp(): Fastify + CORS + multipart + error handler + routes
  config.ts              environment parsing (DB path, CORS, SMTP-test, weights)
  db/
    schema.ts            Drizzle schema (11 tables, see below)
    client.ts            better-sqlite3 factory + migrator
    migrate-cli.ts       npm run db:migrate
  lib/                   normalize helpers, envelopes, errors, Zod API schemas
  services/
    resumeParser.ts      deterministic PDF→text (pdfjs-dist) + heuristic field extraction
    matching.ts          explainable deterministic matching engine
    emailGenerator.ts    EmailGenerator interface + template implementation
    importer.ts          JSON import pipeline (Zod, upserts, source links, report)
    mailer.ts            test-email-only SMTP mailer (recipient locked to TEST_EMAIL)
    store.ts             profile singleton, source lookups, match persistence
  routes/                profile, discover/founders, drafts, outreach/meetings, dashboard
  cli/                   import-data.ts, seed.ts
drizzle/                 generated SQL migrations (npm run db:generate after schema edits)
data/seed.json           sample data (fictional; example.com sources)
tests/                   Vitest: unit + integration on temporary SQLite DBs
```

### Data model

SQLite tables: `candidate_profiles` (singleton row, id-carrying for future multi-user),
`startups` (unique slug/domain), `founders` (unique LinkedIn URL),
`sources` (unique URL), `startup_sources`, `founder_sources`, `matches`,
`email_drafts`, `outreach`, `outreach_activities` (append-only history), `meetings`.
Array-valued fields are stored as JSON text; timestamps are ISO-8601 text; PKs are UUIDs.

### Matching (deterministic, explainable)

Weights (configurable via `MATCH_WEIGHTS` or `buildApp({ weights })`): technical skill
overlap 30%, industry/domain relevance 20%, experience-vs-stage fit 20%, founder
background overlap 15%, location & career preferences 15%.

Missing evidence earns **no points**: an unassessable dimension returns `score: null`,
the overall score is renormalized over available dimensions, and `coverage_percent`
exposes how much of the total weight had evidence (so sparse records don't look
artificially strong). Every dimension returns matched terms, a human-readable summary,
and evidence references (including source URLs where available).

### Email generation

`POST /api/drafts/generate` uses a deterministic template behind the `EmailGenerator`
interface, stating only stored facts (strongest genuine overlap, a specific sourced
startup/founder fact, candidate experience, low-friction CTA). If evidence is
insufficient it returns `422 INSUFFICIENT_EVIDENCE` with the gaps instead of inventing
personalisation. Evidence used is persisted on the draft. No hiring is ever inferred
without a stored signal, and the template never claims one.

### Resume ingestion

`POST /api/profile/resume` (multipart field `file`, alias `resume`/`cv`, PDF ≤ 10 MB)
extracts text with pdfjs-dist and proposes name/email/role/education/experience/skills/
technologies/interests with per-field confidence and `not_found` statuses — heuristics
are labelled as such and missing data is never invented. The original resume text is
preserved on the profile; suggestions only fill empty fields, so a profile edited by the
user is never overwritten by a later upload. Correct fields via `PUT /api/profile`.

## Testing

```bash
npm run test
```

Covers profile CRUD, resume parsing + upload, import (idempotency, field preservation,
partial failure), matching (calculation, missing-data handling, determinism, weights),
evidence-grounded generation + insufficient-evidence, draft persistence/transitions,
outreach transitions + duplicate prevention, meetings, test-email recipient restriction
and unconfigured-SMTP behaviour, and dashboard aggregation. All tests use temporary
SQLite databases and the mailer is faked — no real email is ever sent.

## Notes

- Single-user first: one candidate profile (`GET/PUT /api/profile`); IDs on every entity
  keep future multi-user support straightforward.
- No public admin/import HTTP endpoint by design — importing is a CLI operation.
