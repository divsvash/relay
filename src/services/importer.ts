import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.js';
import {
  EMAIL_STATUSES,
  founderSources,
  founders,
  sources,
  startupSources,
  startups,
  type EmailStatus,
  type Founder,
  type Source,
  type Startup,
} from '../db/schema.js';
import { normalizeDomain, normalizeLinkedin, slugify } from '../lib/normalize.js';

/**
 * JSON import pipeline. Two payload shapes are accepted at this boundary
 * (the research data itself is never modified):
 *
 * 1. Flat (canonical):
 *    {
 *      "startups": [{ "name": "Acme", "domain": "acme.example", ...,
 *                     "sources": [{ "url": "https://...", "title": "..." }] }],
 *      "founders": [{ "name": "Priya", "linkedin_url": "https://linkedin.com/in/...",
 *                     "primary_startup_domain": "acme.example", "sources": [...] }]
 *    }
 *
 * 2. Nested (Instinct dataset): founders live inside their startup:
 *    { "startups": [{ "domain": "acme.example", "founders": [ { …founder… } ] }] }
 *
 * Boundary normalization (applied here, not to the source data):
 * - Explicit `null` for any optional field becomes "absent" (stored as NULL
 *   on insert, never overwrites an existing value on update). Null emails
 *   stay null with status `unknown`; emails are never inferred or upgraded.
 * - Array-valued `experience`/`education` (strings or objects) are joined
 *   losslessly into the existing text columns (objects as `key: value`
 *   pairs), which the matching engine can tokenize as before — no schema
 *   migration needed. List fields accept strings, single strings, or null.
 * - Sources may be objects ({url|href|link|source_url, title|name, …}) or
 *   bare URL strings, via `sources`, `source_urls`, or `source_url`.
 * - Nested founders are associated with their parent startup by domain
 *   (falling back to website/slug/name) before validation.
 *
 * Records are upserted by stable keys (normalized startup domain/slug,
 * normalized founder LinkedIn URL, else email, else name+startup — the
 * name+startup key keeps imports idempotent when LinkedIn/email are null).
 * Fields omitted (null/undefined/empty) in an import never overwrite stored
 * values. Each record is validated with Zod and applied in its own
 * transaction, so one bad record does not corrupt the rest of the import.
 */

/** Losslessly renders string/array/object values into a single text value. */
export function formatTextValue(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((item) => formatTextValue(item)).filter((p): p is string => Boolean(p));
    return parts.length > 0 ? parts.join('\n') : undefined;
  }
  if (typeof value === 'object') {
    const parts = Object.entries(value as Record<string, unknown>)
      .map(([key, v]) => {
        const formatted = formatTextValue(v);
        return formatted ? `${key}: ${formatted}` : null;
      })
      .filter((p): p is string => Boolean(p));
    return parts.length > 0 ? parts.join('; ') : undefined;
  }
  return undefined;
}

/** Optional text field: accepts string | array | object | null. */
const textValue = z
  .union([z.string(), z.array(z.unknown()), z.record(z.string(), z.unknown()), z.null()])
  .optional()
  .transform((v) => formatTextValue(v));

/** Like textValue, but list values are joined with ", " (places, titles). */
const joinedTextValue = z
  .union([z.string(), z.array(z.unknown()), z.record(z.string(), z.unknown()), z.null()])
  .optional()
  .transform((v) => formatTextValue(v)?.replace(/\n/g, ', '));

/** Optional string field: explicit null (or blank) becomes absent. */
const nullableString = z
  .string()
  .nullable()
  .optional()
  .transform((v) => {
    if (v === null || v === undefined) return undefined;
    const trimmed = v.trim();
    return trimmed ? trimmed : undefined;
  });

const stringList = z
  .union([z.string(), z.array(z.unknown()), z.null()])
  .optional()
  .transform((v): string[] | undefined => {
    if (v === null || v === undefined) return undefined;
    if (typeof v === 'string') {
      const trimmed = v.trim();
      return trimmed ? [trimmed] : [];
    }
    const out: string[] = [];
    for (const item of v) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) out.push(trimmed);
      } else if (typeof item === 'number' || typeof item === 'boolean') {
        out.push(String(item));
      } else if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
        const record = item as Record<string, unknown>;
        const nameVal = record.name ?? record.title;
        out.push(typeof nameVal === 'string' && nameVal.trim() ? nameVal.trim() : (formatTextValue(item) as string));
      } else {
        const formatted = formatTextValue(item);
        if (formatted) out.push(formatted);
      }
    }
    return out;
  });

const foundedYear = z
  .union([
    z.number().int().min(1800).max(2100),
    z
      .string()
      .trim()
      .regex(/^\d{4}$/)
      .transform((v) => Number(v)),
    z.null(),
  ])
  .optional()
  .transform((v) => (v === null || v === undefined ? undefined : v));

const emailStatusValue = z
  .preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
    z.union([z.enum(EMAIL_STATUSES), z.null()]).optional(),
  )
  .transform((v) => (v === null || v === undefined ? undefined : v));

export const sourceInputSchema = z.object({
  url: z.string().trim().min(1).pipe(z.url()),
  title: nullableString,
  publisher: nullableString,
  source_type: nullableString,
  accessed_at: nullableString,
});
export type SourceInput = z.infer<typeof sourceInputSchema>;

export const startupInputSchema = z.object({
  name: z.string().trim().min(1),
  slug: nullableString,
  website: nullableString,
  domain: nullableString,
  description: textValue,
  industry: textValue,
  stage: textValue,
  headquarters: joinedTextValue,
  locations: stringList,
  technologies: stringList,
  hiring_signals: stringList,
  size: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v) => (v === null || v === undefined ? undefined : String(v))),
  founded_year: foundedYear,
  sources: z.array(z.unknown()).nullable().optional(),
  source_urls: z.array(z.unknown()).nullable().optional(),
  source_url: nullableString,
  founders: z.array(z.unknown()).nullable().optional(),
});
export type StartupInput = z.infer<typeof startupInputSchema>;

export const founderInputSchema = z.object({
  name: z.string().trim().min(1),
  designation: textValue,
  bio: textValue,
  linkedin_url: nullableString,
  linkedin: nullableString,
  linkedinUrl: nullableString,
  linkedIn: nullableString,
  email: z
    .union([z.email(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : undefined)),
  email_status: emailStatusValue,
  location: joinedTextValue,
  experience: textValue,
  education: textValue,
  skills: stringList,
  primary_startup_id: nullableString,
  primary_startup: nullableString,
  primary_startup_domain: nullableString,
  primary_startup_slug: nullableString,
  startup_domain: nullableString,
  startup_slug: nullableString,
  sources: z.array(z.unknown()).nullable().optional(),
  source_urls: z.array(z.unknown()).nullable().optional(),
  source_url: nullableString,
});
export type FounderInput = z.infer<typeof founderInputSchema>;

const sourceLinkSchema = z.object({
  startup_domain: nullableString,
  startup_slug: nullableString,
  startup_name: nullableString,
  founder_linkedin_url: nullableString,
  founder_name: nullableString,
  source: z.unknown().optional(),
  url: nullableString,
  title: nullableString,
  publisher: nullableString,
  source_type: nullableString,
  accessed_at: nullableString,
});

/** Raised when a founder's startup reference cannot be resolved. */
export class UnresolvedStartupReferenceError extends Error {
  readonly reference: string;
  constructor(reference: string) {
    super(
      `Referenced startup "${reference}" was not found; import startups before founders or fix the reference.`,
    );
    this.name = 'UnresolvedStartupReferenceError';
    this.reference = reference;
  }
}

function pickString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

/**
 * Collects source candidates from a raw record in any supported shape
 * (`sources` / `source_urls` / `source_url` / `source` / `links`; entries
 * may be URL strings or objects), de-duplicated by URL.
 */
export function collectSourceCandidates(record: unknown): Array<Record<string, string>> {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return [];
  const rec = record as Record<string, unknown>;
  const rawEntries: unknown[] = [];
  const pushAll = (value: unknown) => {
    if (Array.isArray(value)) rawEntries.push(...value);
    else if (value !== null && value !== undefined) rawEntries.push(value);
  };
  pushAll(rec.sources);
  pushAll(rec.source_urls);
  pushAll(rec.source_url);
  pushAll(rec.links);
  if (typeof rec.source === 'string' || (rec.source && typeof rec.source === 'object')) pushAll(rec.source);

  const byUrl = new Map<string, Record<string, string>>();
  for (const entry of rawEntries) {
    if (entry === null || entry === undefined) continue;
    let candidate: Record<string, string> | null = null;
    if (typeof entry === 'string') {
      const url = entry.trim();
      if (url) candidate = { url };
    } else if (typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const url = pickString(obj, ['url', 'href', 'link', 'source_url', 'sourceUrl']);
      if (url) {
        candidate = { url };
        const title = pickString(obj, ['title', 'name']);
        const publisher = pickString(obj, ['publisher', 'publisher_name', 'publisherName']);
        const sourceType = pickString(obj, ['source_type', 'type', 'kind']);
        const accessedAt = pickString(obj, ['accessed_at', 'accessedAt']);
        if (title) candidate.title = title;
        if (publisher) candidate.publisher = publisher;
        if (sourceType) candidate.source_type = sourceType;
        if (accessedAt) candidate.accessed_at = accessedAt;
      }
    }
    const candidateUrl = candidate?.url;
    if (candidate && candidateUrl && !byUrl.has(candidateUrl)) byUrl.set(candidateUrl, candidate);
  }
  return [...byUrl.values()];
}

/** Validates collected source candidates, splitting valid from invalid. */
function validateSourceCandidates(
  candidates: Array<Record<string, string>>,
): { valid: SourceInput[]; errors: string[] } {
  const valid: SourceInput[] = [];
  const errors: string[] = [];
  for (const candidate of candidates) {
    const parsed = sourceInputSchema.safeParse(candidate);
    if (parsed.success) valid.push(parsed.data);
    else errors.push(`invalid source "${candidate.url}": ${formatZodError(parsed.error)}`);
  }
  return { valid, errors };
}

export const importPayloadSchema = z.object({
  startups: z.array(z.unknown()).optional().default([]),
  founders: z.array(z.unknown()).optional().default([]),
  startup_sources: z.array(sourceLinkSchema).optional().default([]),
  founder_sources: z.array(sourceLinkSchema).optional().default([]),
});
export type ImportPayload = z.infer<typeof importPayloadSchema>;

export interface ImportCounts {
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
}

export interface UnresolvedStartupReference {
  founder_identifier: string;
  startup_reference: string;
  reason: string;
}

export interface ImportReport {
  startups: ImportCounts;
  founders: ImportCounts;
  sources: ImportCounts;
  /** Founders whose startup reference could not be resolved (also counted as failed). */
  unresolved_startup_references: UnresolvedStartupReference[];
  /** Successfully imported founders that ended up with no linked sources. */
  missing_founder_sources: Array<{ founder_id: string; founder_name: string }>;
  warnings: string[];
  errors: Array<{ section: string; index: number; identifier: string; message: string }>;
}

const emptyCounts = (): ImportCounts => ({ inserted: 0, updated: 0, skipped: 0, failed: 0 });

type UpsertOutcome = 'inserted' | 'updated' | 'skipped';

const nonEmpty = (v: string | null | undefined): v is string => Boolean(v && v.trim().length > 0);
const nonEmptyList = (v: string[] | undefined): v is string[] => Boolean(v && v.length > 0);

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function applyPatch<T extends Record<string, unknown>>(
  existing: T,
  patch: Partial<T>,
): { changed: boolean; values: Partial<T> } {
  const values: Partial<T> = {};
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    values[key as keyof T] = value;
    if (!sameValue(existing[key], value)) changed = true;
  }
  return { changed, values };
}

/** Resolves a startup reference (id, domain, slug or name) to a stored row. */
export function resolveStartup(db: Db, ref: string): Startup | null {
  const byId = db.select().from(startups).where(eq(startups.id, ref)).all();
  if (byId[0]) return byId[0];
  const domain = normalizeDomain(ref);
  if (domain) {
    const byDomain = db.select().from(startups).where(eq(startups.domain, domain)).all();
    if (byDomain[0]) return byDomain[0];
  }
  const slug = slugify(ref);
  if (slug) {
    const bySlug = db.select().from(startups).where(eq(startups.slug, slug)).all();
    if (bySlug[0]) return bySlug[0];
  }
  const all = db.select().from(startups).all();
  return all.find((s) => s.name.trim().toLowerCase() === ref.trim().toLowerCase()) ?? null;
}

function upsertSource(db: Db, input: SourceInput): { source: Source; outcome: UpsertOutcome } {
  const url = input.url.trim();
  const existing = db.select().from(sources).where(eq(sources.url, url)).all()[0];
  if (!existing) {
    const inserted = db
      .insert(sources)
      .values({
        url,
        title: nonEmpty(input.title) ? input.title : null,
        publisher: nonEmpty(input.publisher) ? input.publisher : null,
        source_type: nonEmpty(input.source_type) ? input.source_type : 'webpage',
        ...(nonEmpty(input.accessed_at) ? { accessed_at: input.accessed_at } : {}),
      })
      .returning()
      .all();
    return { source: inserted[0] as Source, outcome: 'inserted' };
  }
  const patch: Partial<Source> = {};
  if (nonEmpty(input.title)) patch.title = input.title;
  if (nonEmpty(input.publisher)) patch.publisher = input.publisher;
  if (nonEmpty(input.source_type)) patch.source_type = input.source_type;
  if (nonEmpty(input.accessed_at)) patch.accessed_at = input.accessed_at;
  const { changed, values } = applyPatch(existing as unknown as Record<string, unknown>, patch as Record<string, unknown>);
  if (!changed) return { source: existing, outcome: 'skipped' };
  const updated = db.update(sources).set(values).where(eq(sources.id, existing.id)).returning().all();
  return { source: (updated[0] ?? existing) as Source, outcome: 'updated' };
}

function linkStartupSource(db: Db, startupId: string, sourceId: string): void {
  const existing = db
    .select()
    .from(startupSources)
    .where(eq(startupSources.startup_id, startupId))
    .all()
    .some((r) => r.source_id === sourceId);
  if (!existing) db.insert(startupSources).values({ startup_id: startupId, source_id: sourceId }).run();
}

function linkFounderSource(db: Db, founderId: string, sourceId: string): void {
  const existing = db
    .select()
    .from(founderSources)
    .where(eq(founderSources.founder_id, founderId))
    .all()
    .some((r) => r.source_id === sourceId);
  if (!existing) db.insert(founderSources).values({ founder_id: founderId, source_id: sourceId }).run();
}

function upsertStartup(db: Db, input: StartupInput): { startup: Startup; outcome: UpsertOutcome } {
  const domain = normalizeDomain(input.domain ?? input.website);
  const slug = nonEmpty(input.slug) ? slugify(input.slug as string) : slugify(input.name);

  let existing: Startup | undefined;
  if (domain) existing = db.select().from(startups).where(eq(startups.domain, domain)).all()[0];
  if (!existing && slug) existing = db.select().from(startups).where(eq(startups.slug, slug)).all()[0];
  if (!existing) {
    const all = db.select().from(startups).all();
    existing = all.find((s) => s.name.trim().toLowerCase() === input.name.trim().toLowerCase());
  }

  if (!existing) {
    const inserted = db
      .insert(startups)
      .values({
        name: input.name,
        slug,
        website: nonEmpty(input.website) ? input.website : null,
        domain,
        description: nonEmpty(input.description) ? input.description : null,
        industry: nonEmpty(input.industry) ? input.industry : null,
        stage: nonEmpty(input.stage) ? input.stage : null,
        headquarters: nonEmpty(input.headquarters) ? input.headquarters : null,
        locations: input.locations ?? [],
        technologies: input.technologies ?? [],
        hiring_signals: input.hiring_signals ?? [],
        size: nonEmpty(input.size) ? input.size : null,
        founded_year: input.founded_year ?? null,
      })
      .returning()
      .all();
    return { startup: inserted[0] as Startup, outcome: 'inserted' };
  }

  const patch: Partial<Startup> = {};
  if (nonEmpty(input.website)) patch.website = input.website;
  if (domain) patch.domain = domain;
  if (nonEmpty(input.description)) patch.description = input.description;
  if (nonEmpty(input.industry)) patch.industry = input.industry;
  if (nonEmpty(input.stage)) patch.stage = input.stage;
  if (nonEmpty(input.headquarters)) patch.headquarters = input.headquarters;
  if (nonEmptyList(input.locations)) patch.locations = input.locations;
  if (nonEmptyList(input.technologies)) patch.technologies = input.technologies;
  if (nonEmptyList(input.hiring_signals)) patch.hiring_signals = input.hiring_signals;
  if (nonEmpty(input.size)) patch.size = input.size;
  if (input.founded_year !== undefined && input.founded_year !== null) patch.founded_year = input.founded_year;

  const { changed, values } = applyPatch(
    existing as unknown as Record<string, unknown>,
    patch as Record<string, unknown>,
  );
  if (!changed) return { startup: existing, outcome: 'skipped' };
  const updated = db.update(startups).set(values).where(eq(startups.id, existing.id)).returning().all();
  return { startup: (updated[0] ?? existing) as Startup, outcome: 'updated' };
}

function upsertFounder(db: Db, input: FounderInput): { founder: Founder; outcome: UpsertOutcome } {
  const startupRef =
    input.primary_startup_domain ??
    input.startup_domain ??
    input.primary_startup_slug ??
    input.startup_slug ??
    input.primary_startup_id ??
    input.primary_startup ??
    null;

  let startup: Startup | null = null;
  if (startupRef) {
    startup = resolveStartup(db, startupRef);
    if (!startup) throw new UnresolvedStartupReferenceError(startupRef);
  }

  const linkedin = normalizeLinkedin(input.linkedin_url ?? input.linkedin ?? input.linkedinUrl ?? input.linkedIn);
  let existing: Founder | undefined;
  if (linkedin) {
    const all = db.select().from(founders).all();
    existing = all.find((f) => normalizeLinkedin(f.linkedin_url) === linkedin);
  }
  if (!existing && nonEmpty(input.email)) {
    existing = db.select().from(founders).where(eq(founders.email, input.email as string)).all()[0];
  }
  if (!existing) {
    // No stable URL/email key (e.g. LinkedIn and email are null): fall back
    // to normalized name + startup so re-imports stay idempotent. A unique
    // name match is reused even if the startup changed.
    const normalizeName = (n: string): string => n.trim().toLowerCase().replace(/\s+/g, ' ');
    const byName = db
      .select()
      .from(founders)
      .all()
      .filter((f) => normalizeName(f.name) === normalizeName(input.name));
    existing =
      byName.find((f) => (f.primary_startup_id ?? null) === (startup?.id ?? null)) ??
      (byName.length === 1 ? byName[0] : startup ? undefined : byName[0]);
  }

  // An absent email can never carry an inferred/verified status, and an
  // absent status never upgrades `unknown` — emails are only ever stored
  // exactly as supplied.
  const requestedStatus = input.email_status;
  const statusContradictsMissingEmail =
    !nonEmpty(input.email) && (requestedStatus === 'pattern_inferred' || requestedStatus === 'verified');
  const emailStatus: EmailStatus | undefined =
    requestedStatus && !statusContradictsMissingEmail ? requestedStatus : undefined;

  if (!existing) {
    const inserted = db
      .insert(founders)
      .values({
        name: input.name,
        designation: nonEmpty(input.designation) ? input.designation : null,
        bio: nonEmpty(input.bio) ? input.bio : null,
        linkedin_url: linkedin,
        email: nonEmpty(input.email) ? input.email : null,
        email_status: emailStatus ?? 'unknown',
        location: nonEmpty(input.location) ? input.location : null,
        experience: nonEmpty(input.experience) ? input.experience : null,
        education: nonEmpty(input.education) ? input.education : null,
        skills: input.skills ?? [],
        primary_startup_id: startup?.id ?? null,
      })
      .returning()
      .all();
    return { founder: inserted[0] as Founder, outcome: 'inserted' };
  }

  const patch: Partial<Founder> = {};
  if (nonEmpty(input.designation)) patch.designation = input.designation;
  if (nonEmpty(input.bio)) patch.bio = input.bio;
  if (linkedin) patch.linkedin_url = linkedin;
  if (nonEmpty(input.email)) patch.email = input.email;
  if (emailStatus) patch.email_status = emailStatus;
  if (nonEmpty(input.location)) patch.location = input.location;
  if (nonEmpty(input.experience)) patch.experience = input.experience;
  if (nonEmpty(input.education)) patch.education = input.education;
  if (nonEmptyList(input.skills)) patch.skills = input.skills;
  if (startup) patch.primary_startup_id = startup.id;

  const { changed, values } = applyPatch(
    existing as unknown as Record<string, unknown>,
    patch as Record<string, unknown>,
  );
  if (!changed) return { founder: existing, outcome: 'skipped' };
  const updated = db.update(founders).set(values).where(eq(founders.id, existing.id)).returning().all();
  return { founder: (updated[0] ?? existing) as Founder, outcome: 'updated' };
}

function formatZodError(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}

function canonicalizeFounderRaw(raw: unknown, startupReference: string | null): unknown {
  if (typeof raw === 'string' && raw.trim()) {
    return startupReference ? { name: raw.trim(), primary_startup_domain: startupReference } : { name: raw.trim() };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    // Nested association is authoritative: the parent startup's domain wins.
    return startupReference ? { ...(raw as Record<string, unknown>), primary_startup_domain: startupReference } : raw;
  }
  return raw;
}

export function importData(db: Db, payload: unknown): ImportReport {
  const unwrapped = Array.isArray(payload)
    ? { startups: payload }
    : typeof payload === 'object' && payload !== null && 'data' in (payload as Record<string, unknown>)
      ? (payload as Record<string, unknown>).data
      : payload;
  const parsed = importPayloadSchema.safeParse(unwrapped);
  if (!parsed.success) {
    throw new Error(`Invalid import payload: ${formatZodError(parsed.error)}`);
  }
  const data = parsed.data;
  const report: ImportReport = {
    startups: emptyCounts(),
    founders: emptyCounts(),
    sources: emptyCounts(),
    unresolved_startup_references: [],
    missing_founder_sources: [],
    warnings: [],
    errors: [],
  };

  const recordSource = (outcome: UpsertOutcome) => {
    report.sources[outcome] += 1;
  };

  // Nested founders (startups[].founders) extracted up front, keyed to their
  // parent startup by domain (falling back to website/slug/name).
  const nestedFounderJobs: Array<{ raw: unknown; startupReference: string }> = [];

  // Startups first so founder references can resolve.
  data.startups.forEach((raw, index) => {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const record = raw as Record<string, unknown>;
      if (Array.isArray(record.founders)) {
        const startupReference =
          pickString(record, ['domain', 'website', 'slug', 'name']) ?? `#startup-${index}`;
        for (const founderRaw of record.founders) {
          nestedFounderJobs.push({ raw: founderRaw, startupReference });
        }
      }
    }
    const validated = startupInputSchema.safeParse(raw);
    if (!validated.success) {
      report.startups.failed += 1;
      report.errors.push({
        section: 'startups', index,
        identifier: (raw as { name?: string })?.name ?? `#${index}`,
        message: formatZodError(validated.error),
      });
      return;
    }
    const startupSourcesChecked = validateSourceCandidates(collectSourceCandidates(raw));
    try {
      const outcome = db.transaction((tx) => {
        const txDb = tx as unknown as Db;
        const sourceOutcomes: UpsertOutcome[] = [];
        const result = upsertStartup(txDb, validated.data);
        for (const sourceInput of startupSourcesChecked.valid) {
          const s = upsertSource(txDb, sourceInput);
          sourceOutcomes.push(s.outcome);
          linkStartupSource(txDb, result.startup.id, s.source.id);
        }
        return { outcome: result.outcome, sourceOutcomes };
      });
      for (const sourceOutcome of outcome.sourceOutcomes) recordSource(sourceOutcome);
      for (const message of startupSourcesChecked.errors) {
        report.sources.failed += 1;
        report.errors.push({ section: 'sources', index, identifier: validated.data.name, message });
      }
      report.startups[outcome.outcome] += 1;
    } catch (err) {
      report.startups.failed += 1;
      report.errors.push({
        section: 'startups', index, identifier: validated.data.name,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Founders: flat top-level records plus nested records normalized to the
  // same canonical shape (associated with their parent startup by domain).
  const founderEntries: Array<{ raw: unknown; startupReference: string | null }> = [
    ...data.founders.map((raw) => ({ raw, startupReference: null as string | null })),
    ...nestedFounderJobs.map((job) => ({ raw: job.raw, startupReference: job.startupReference as string | null })),
  ];
  const touchedFounders = new Map<string, string>();

  founderEntries.forEach((entry, index) => {
    const canonicalRaw = canonicalizeFounderRaw(entry.raw, entry.startupReference);
    const validated = founderInputSchema.safeParse(canonicalRaw);
    if (!validated.success) {
      report.founders.failed += 1;
      report.errors.push({
        section: 'founders', index,
        identifier:
          (canonicalRaw as { name?: string } | null)?.name ??
          (entry.raw as { name?: string } | null)?.name ??
          `#${index}`,
        message: formatZodError(validated.error),
      });
      return;
    }
    const founderSourcesChecked = validateSourceCandidates(collectSourceCandidates(canonicalRaw));
    try {
      const outcome = db.transaction((tx) => {
        const txDb = tx as unknown as Db;
        const sourceOutcomes: UpsertOutcome[] = [];
        const result = upsertFounder(txDb, validated.data);
        for (const sourceInput of founderSourcesChecked.valid) {
          const s = upsertSource(txDb, sourceInput);
          sourceOutcomes.push(s.outcome);
          linkFounderSource(txDb, result.founder.id, s.source.id);
        }
        return { outcome: result.outcome, sourceOutcomes, founderId: result.founder.id };
      });
      for (const sourceOutcome of outcome.sourceOutcomes) recordSource(sourceOutcome);
      for (const message of founderSourcesChecked.errors) {
        report.sources.failed += 1;
        report.errors.push({ section: 'sources', index, identifier: validated.data.name, message });
      }
      touchedFounders.set(outcome.founderId, validated.data.name);
      report.founders[outcome.outcome] += 1;
    } catch (err) {
      report.founders.failed += 1;
      if (err instanceof UnresolvedStartupReferenceError) {
        report.unresolved_startup_references.push({
          founder_identifier: validated.data.name,
          startup_reference: err.reference,
          reason: err.message,
        });
      }
      report.errors.push({
        section: 'founders', index, identifier: validated.data.name,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Standalone source links.
  const processLink = (
    section: 'startup_sources' | 'founder_sources',
    links: Array<z.infer<typeof sourceLinkSchema>>,
  ) => {
    links.forEach((link, index) => {
      try {
        const rawSource: unknown =
          link.source ??
          (link.url
            ? { url: link.url, title: link.title, publisher: link.publisher, source_type: link.source_type, accessed_at: link.accessed_at }
            : null);
        const candidates = collectSourceCandidates({ sources: [rawSource] });
        const checked = candidates.length > 0 ? validateSourceCandidates(candidates) : { valid: [], errors: [] };
        const sourceInput = checked.valid[0];
        if (!sourceInput) {
          throw new Error(
            checked.errors[0] ?? 'Source link has neither a source object nor a url.',
          );
        }
        const sourceOutcome = db.transaction((tx) => {
          const txDb = tx as unknown as Db;
          const s = upsertSource(txDb, sourceInput);
          if (section === 'startup_sources') {
            const ref = link.startup_domain ?? link.startup_slug ?? link.startup_name;
            if (!ref) throw new Error('startup_sources entry is missing a startup reference.');
            const startup = resolveStartup(txDb, ref);
            if (!startup) throw new Error(`Startup "${ref}" not found for source link.`);
            linkStartupSource(txDb, startup.id, s.source.id);
          } else {
            const linkedin = normalizeLinkedin(link.founder_linkedin_url);
            const all = txDb.select().from(founders).all();
            const founder =
              all.find((f) => linkedin && normalizeLinkedin(f.linkedin_url) === linkedin) ??
              (link.founder_name ? all.find((f) => f.name.trim().toLowerCase() === (link.founder_name as string).trim().toLowerCase()) : undefined);
            if (!founder) throw new Error('Founder not found for source link.');
            linkFounderSource(txDb, founder.id, s.source.id);
          }
          return s.outcome;
        });
        recordSource(sourceOutcome);
      } catch (err) {
        report.sources.failed += 1;
        report.errors.push({
          section, index, identifier: `#${index}`,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  };
  processLink('startup_sources', data.startup_sources);
  processLink('founder_sources', data.founder_sources);

  // Any successfully imported founder with no linked source is reported
  // (informational — a startup-level source does not count as a founder source).
  for (const [founderId, founderName] of touchedFounders) {
    const links = db.select().from(founderSources).where(eq(founderSources.founder_id, founderId)).all();
    if (links.length === 0) {
      report.missing_founder_sources.push({ founder_id: founderId, founder_name: founderName });
    }
  }

  return report;
}
