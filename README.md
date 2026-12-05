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
npm run db:seed             # illustrative sample startups/founders + sample profile
npm run dev                 # http://localhost:3000  (GET /health to verify)
```

Seeded data is **fictional sample data** (`data/seed.json`, sources on `example.com`)
provided so the workflow can be explored immediately. Replace it with real, sourced
records via the import pipeline below before any real use.

### Required commands

| Command | Purpose |
|---|---|
| `npm run dev` | Run in watch mode (tsx) |
| `npm run build` | Type-check (strict TS) and compile to `dist/` |
| `npm start` | Run the compiled build |
| `npm run test` | Vitest suite (temporary SQLite databases) |
| `npm run db:migrate` | Apply Drizzle migrations to `DATABASE_PATH` |
| `npm run db:seed` | Import `data/seed.json` + sample profile (idempotent) |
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

Input shape:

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
- Upserts use stable keys: normalized startup **domain** (else slug/name) and normalized
  founder **LinkedIn URL** (else email/name+startup). Re-importing the same file is a
  no-op (`skipped`); changing a field counts as `updated`.
- Fields omitted in a later import never overwrite stored values; sources are upserted
  by URL and linked via `startup_sources` / `founder_sources`. Standalone links can be
  supplied as top-level `startup_sources` / `founder_sources` arrays.
- The CLI prints `inserted/updated/skipped/failed` per section and exits non-zero if any
  record failed (successful records remain committed).
- Founder `email_status` is one of `unknown`, `publicly_published`, `pattern_inferred`,
  `verified`, `invalid`. An inferred address is never treated as verified.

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
