# Relay API Documentation

Base URL: `http://localhost:3000` (configurable). All request/response bodies are JSON
except the resume upload (multipart).

## Conventions

**Envelope** (all `/api/*` responses):

```json
{ "success": true, "data": { /* … */ } }
{ "success": true, "data": [ /* … */ ], "meta": { "page": 1, "limit": 20, "total": 42, "total_pages": 3 } }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ … ] } }
```

- `meta` is present on paginated list endpoints (`page` ≥ 1, `limit` 1–100, default 20).
- Errors: `400` validation/parse problems, `403` forbidden recipient, `404` missing
  resource, `409` state conflict (invalid transition / duplicate), `413` file too large,
  `422` insufficient evidence, `502` SMTP send failure, `503` SMTP not configured.
- Timestamps are ISO-8601 strings. Array fields are JSON arrays.
- `GET /health` returns `{ "status": "ok", "timestamp": "…" }` (no envelope).

## Health

### `GET /health`
Liveness check. → `200 { status, timestamp }`.

## Candidate profile

The profile is a singleton (single-user first). It is fully editable independently of the
uploaded CV.

Profile fields: `id, name, email, current_role, education, experience_summary, skills[],
technologies[], interests[], preferred_company_stages[], preferred_industries[],
preferred_locations[], resume_text, resume_filename, created_at, updated_at`, plus the
structured resume fields `location`, `professional_summary`, `employment_history[]`
(`{role, organization, dates, description}`), `projects[]`
(`{name, description, technologies[]}`), `education_details[]`
(`{institution, degree, specialization, dates, cgpa}`), `certifications[]` and
`achievements[]`. `PUT /api/profile` accepts all of these; the legacy text fields
`education` / `experience_summary` remain supported (the frontend mirrors the
professional summary into `experience_summary`).

### `GET /api/profile`
→ `200` profile. `404 PROFILE_NOT_FOUND`-style envelope (`NOT_FOUND`) if none exists yet.

### `PUT /api/profile`
Body: any subset of the editable fields (all optional; `email` must be a valid email or
`""`). Creates the profile if absent, otherwise patches provided fields only.
→ `200` updated profile.

### `POST /api/profile/resume`
`multipart/form-data`, file field `file` (aliases: `resume`, `cv`), PDF only, ≤ 10 MB.
Text extraction and semantic profile extraction are separate steps: the PDF text is
segmented into sections (summary, experience, projects, education, skills,
technologies, certifications, achievements, interests), structured entities are parsed
per section, technologies are canonicalized, and certifications/achievements are kept
out of skills. A professional summary is never placed into employment history, and
interests are only reported when explicitly stated. Missing data is reported, never
invented.

→ `201` (new profile) or `200`:

```json
{ "success": true, "data": {
  "profile": { /* stored profile, incl. preserved resume_text + resume_filename */ },
  "resume_filename": "cv.pdf",
  "extraction": {
    "name": "Aarav Sharma", "email": "…", "location": "Bangalore", "current_role": "…",
    "professional_summary": "…",
    "employment_history": [{ "role": "…", "organization": "…", "dates": "…", "description": "…" }],
    "projects": [{ "name": "…", "description": "…", "technologies": ["TypeScript"] }],
    "education": "B.Tech in Computer Science, Example Institute, (2016-2020), CGPA: 8.7",
    "education_details": [{ "institution": "…", "degree": "B.Tech", "specialization": "Computer Science", "dates": "2016-2020", "cgpa": "CGPA: 8.7" }],
    "experience_summary": "…",            // legacy mirror of professional_summary
    "skills": ["System Design"], "technologies": ["TypeScript", "Node.js"],
    "certifications": ["AWS Certified Developer"], "achievements": ["…"],
    "interests": [],
    "confidence": { "email": "high", "name": "medium", "…": "low" },
    "extraction_status": { "name": "extracted", "education": "not_found", "…": "…" },
    "fields": { "skills": { "confidence": "high", "status": "extracted", "source_section": "skills", "evidence": "…", "requires_confirmation": false } },
    "conflicts": [{ "field": "email", "values": ["a@x.com", "b@x.com"], "message": "…" }],
    "warnings": ["Name was heuristically detected …"]
  },
  "note": "…"
}}
```

Each field in `fields` carries confidence, status, source section and evidence, plus
whether human confirmation is required; `conflicts` lists values that need a human
choice instead of silently picking one. Suggestions only fill fields that are
currently empty on the stored profile; user-edited values are preserved. Errors:
`400 NO_FILE` (missing/wrong content type), `400 EMPTY_FILE`,
`400 UNSUPPORTED_FILE_TYPE` (non-PDF), `400 PDF_PARSE_FAILED`
(corrupt/encrypted/image-only), `413 FILE_TOO_LARGE`.

## Discovery & founders

Match object (returned by discover and founder detail):

```json
{ "id": "…", "computed_at": "…",
  "overall_score": 79.8, "coverage_percent": 100,
  "score_breakdown": {
    "dimensions": {
      "technical_skill_overlap": { "score": 75, "weight": 30, "available": true,
        "summary": "Shared technical terms: …", "matched": ["typescript"], "evidence": [ … ] },
      "industry_domain_relevance": { "…": "…" },
      "experience_stage_fit": { "…": "…" },
      "founder_background_overlap": { "…": "…" },
      "location_preferences": { "…": "…" }
    },
    "weights": { "technical_skill_overlap": 30, "industry_domain_relevance": 20,
                 "experience_stage_fit": 20, "founder_background_overlap": 15,
                 "location_preferences": 15 }
  },
  "match_reasons": ["…"],
  "weak_dimensions": ["industry_domain_relevance"],
  "missing_dimensions": [],
  "evidence_references": [ { "kind": "startup|founder|candidate|source", "id": "…",
                              "field": "industry", "value": "Fintech", "url": "https://…" } ]
}
```

Unavailable dimensions have `score: null, available: false`. The overall score is
renormalized over available dimensions; `coverage_percent` shows evidence coverage.
Matches are recomputed deterministically and persisted on each discover/detail call.

### `GET /api/discover`
Query: `search`, `industry`, `stage`, `location`, `min_score` (0–100), `page`, `limit`,
`sort` (`relevance`|`score` default, or `name`).
→ `200` paginated `[{ founder, startup, sources, match }]`, relevance = score desc.
If no candidate profile exists yet, `match` is `null` and scores sort as 0.

### `GET /api/founders`
Paginated raw list `[{ founder, startup }]`. Query: `page`, `limit`.

### `GET /api/founders/:id`
→ `200 { founder, startup, sources, founder_sources, startup_sources, match }`.
`404` if the founder does not exist.

## Email drafts

Draft fields: `id, founder_id, startup_id, subject, body, personalization_evidence[],
status, created_at, updated_at`. Statuses: `generated → edited → approved → test_sent`
(content edits to an approved draft revert it to `edited`).

### `POST /api/drafts/generate`
Body: `{ "founder_id": "…", "candidate_profile_id": "…" }`.
→ `201` draft plus its `match`. If supported facts are insufficient →
`422 INSUFFICIENT_EVIDENCE` with `details.gaps[]` and `details.coverage_percent`;
nothing is invented and no draft is stored. `404` if founder/candidate missing.

### `GET /api/drafts`
Query: `page`, `limit`, `status`. → paginated drafts, newest first.

### `GET /api/drafts/:id`
→ `200` draft or `404`.

### `PATCH /api/drafts/:id`
Body: any of `{ subject, body, status }`. Allowed status transitions:
`generated→edited|approved`, `edited→approved`. Editing a `test_sent` draft → `409`.
→ `200` updated draft; invalid transition → `409 CONFLICT` with `details.allowed`.

### `POST /api/drafts/:id/test-send` (alias `POST /api/drafts/:id/send-test`)
**Test sending only.** The recipient is locked server-side to `TEST_EMAIL`:
- Body may include `{ "recipient": "…" }`; any value other than `TEST_EMAIL` → `403 TEST_RECIPIENT_ONLY` (before any send attempt).
- If SMTP/`TEST_EMAIL` is not configured → `503 SMTP_NOT_CONFIGURED`, draft retained.
- Draft must be `approved` (or already `test_sent` for a re-send) → otherwise `409`.
- On success → `200` draft with `status: "test_sent"`, `sent_to`, `test_only: true`.
  SMTP failures → `502 SMTP_SEND_FAILED`, draft retained. Credentials are never returned.

## Outreach CRM

Outreach fields: `id, founder_id, startup_id, draft_id, status, contacted_at,
last_activity_at, notes, created_at, updated_at` (+ `activity_history` on single-record
responses). Statuses advance one step at a time:
`contacted → replied → meeting_set → completed`. Every create/transition appends to
`outreach_activities`.

### `GET /api/outreach`
Query: `page`, `limit`, `status`. → paginated records, most recently active first.

### `POST /api/outreach`
Body: `{ founder_id (required), startup_id?, draft_id?, notes? }`. `startup_id` defaults
to the founder's primary startup. If the draft belongs to another founder → `400`.
If an active (non-`completed`) record already exists for the founder → `409` with
`details.existing_outreach_id`. → `201` record with `activity_history`.

### `GET /api/outreach/:id`
→ `200` record incl. full `activity_history`, or `404`.

### `PATCH /api/outreach/:id`
Body: any of `{ status, notes }`. A new status must be exactly the next stage;
skips/backwards moves and any move out of `completed` → `409` with `details.allowed_next`.
Notes-only patches are allowed at any stage. → `200` record with history.

## Meetings

Meeting fields: `id, outreach_id, founder_id, title, scheduled_at, meeting_url, notes,
status (scheduled|completed|cancelled), created_at`.

### `GET /api/meetings`
Query: `page`, `limit`, `status`, `upcoming=true` (future `scheduled` meetings).
Sorted by `scheduled_at` ascending.

### `POST /api/meetings`
Body: `{ outreach_id (required), title (required), scheduled_at (required, ISO-8601),
meeting_url?, notes?, status?, founder_id? }`. `founder_id` is derived from the outreach
record; a mismatched supplied value → `400`. Completed outreach → `409`. If the outreach
is `replied`, it auto-advances to `meeting_set` (history preserved). → `201` meeting.

### `PATCH /api/meetings/:id`
Body: any of `{ title, scheduled_at, meeting_url, notes, status }`. → `200` meeting.

## Dashboard

### `GET /api/dashboard`
Computed from persisted records (matches are refreshed first):

```json
{ "success": true, "data": {
  "total_founders_discovered": 4, "total_startups": 4,
  "matches_available": 2, "match_threshold": 60,
  "drafts_generated": 3, "drafts_awaiting_review": 1,
  "outreach_by_status": { "contacted": 1, "replied": 0, "meeting_set": 1, "completed": 0 },
  "upcoming_meetings": [ /* next 10 future scheduled meetings */ ],
  "upcoming_meetings_count": 1,
  "recent_activity": [ { "type": "outreach_activity|draft|meeting", "id": "…",
                          "message": "…", "created_at": "…" } ]
}}
```

`matches_available` counts persisted matches with `overall_score ≥ 60` for the current
candidate profile.
