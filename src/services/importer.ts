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
 * JSON import pipeline.
 *
 * Canonical input shape:
 * {
 *   "startups": [{ "name": "Acme", "domain": "acme.example", ...,
 *                  "sources": [{ "url": "https://...", "title": "..." }] }],
 *   "founders": [{ "name": "Priya", "linkedin_url": "https://linkedin.com/in/...",
 *                  "primary_startup_domain": "acme.example", "sources": [...] }]
 * }
 *
 * Records are upserted by stable keys (normalized startup domain/slug,
 * normalized founder LinkedIn URL). Fields omitted (null/undefined/empty)
 * in an import never overwrite stored values. Each record is validated
 * with Zod and applied in its own transaction, so one bad record does not
 * corrupt or roll back the rest of the import.
 */

const stringList = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) => (v === undefined ? undefined : Array.isArray(v) ? v : v ? [v] : []));

export const sourceInputSchema = z.object({
  url: z.url(),
  title: z.string().optional(),
  publisher: z.string().optional(),
  source_type: z.string().optional(),
  accessed_at: z.string().optional(),
});
export type SourceInput = z.infer<typeof sourceInputSchema>;

export const startupInputSchema = z.object({
  name: z.string().trim().min(1),
  slug: z.string().trim().optional(),
  website: z.string().optional(),
  domain: z.string().trim().optional(),
  description: z.string().optional(),
  industry: z.string().optional(),
  stage: z.string().optional(),
  headquarters: z.string().optional(),
  locations: stringList,
  technologies: stringList,
  hiring_signals: stringList,
  size: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? undefined : String(v))),
  founded_year: z.coerce.number().int().optional(),
  sources: z.array(sourceInputSchema).optional(),
});
export type StartupInput = z.infer<typeof startupInputSchema>;

export const founderInputSchema = z.object({
  name: z.string().trim().min(1),
  designation: z.string().optional(),
  bio: z.string().optional(),
  linkedin_url: z.string().trim().min(1).optional(),
  email: z.email().optional().or(z.literal('')),
  email_status: z.enum(EMAIL_STATUSES).optional(),
  location: z.string().optional(),
  experience: z.string().optional(),
  education: z.string().optional(),
  skills: stringList,
  primary_startup_id: z.string().optional(),
  primary_startup: z.string().optional(),
  primary_startup_domain: z.string().optional(),
  primary_startup_slug: z.string().optional(),
  startup_domain: z.string().optional(),
  startup_slug: z.string().optional(),
  sources: z.array(sourceInputSchema).optional(),
});
export type FounderInput = z.infer<typeof founderInputSchema>;

const sourceLinkSchema = z.object({
  startup_domain: z.string().optional(),
  startup_slug: z.string().optional(),
  startup_name: z.string().optional(),
  founder_linkedin_url: z.string().optional(),
  founder_name: z.string().optional(),
  source: sourceInputSchema.optional(),
  url: z.url().optional(),
  title: z.string().optional(),
  publisher: z.string().optional(),
  source_type: z.string().optional(),
});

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

export interface ImportReport {
  startups: ImportCounts;
  founders: ImportCounts;
  sources: ImportCounts;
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
    if (!startup) {
      throw new Error(`Referenced startup "${startupRef}" was not found; import startups before founders or fix the reference.`);
    }
  }

  const linkedin = normalizeLinkedin(input.linkedin_url);
  let existing: Founder | undefined;
  if (linkedin) {
    const all = db.select().from(founders).all();
    existing = all.find((f) => normalizeLinkedin(f.linkedin_url) === linkedin);
  }
  if (!existing && nonEmpty(input.email)) {
    existing = db.select().from(founders).where(eq(founders.email, input.email as string)).all()[0];
  }
  if (!existing) {
    const byName = db.select().from(founders).where(eq(founders.name, input.name)).all();
    existing =
      byName.find((f) => (f.primary_startup_id ?? null) === (startup?.id ?? null)) ?? (startup ? undefined : byName[0]);
  }

  const emailStatus: EmailStatus | undefined = input.email_status;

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

export function importData(db: Db, payload: unknown): ImportReport {
  const parsed = importPayloadSchema.safeParse(
    typeof payload === 'object' && payload !== null && 'data' in (payload as Record<string, unknown>)
      ? (payload as Record<string, unknown>).data
      : payload,
  );
  if (!parsed.success) {
    throw new Error(`Invalid import payload: ${formatZodError(parsed.error)}`);
  }
  const data = parsed.data;
  const report: ImportReport = {
    startups: emptyCounts(),
    founders: emptyCounts(),
    sources: emptyCounts(),
    warnings: [],
    errors: [],
  };

  const recordSource = (outcome: UpsertOutcome) => {
    report.sources[outcome] += 1;
  };

  // Startups first so founder references can resolve.
  data.startups.forEach((raw, index) => {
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
    try {
      const outcome = db.transaction((tx) => {
        const txDb = tx as unknown as Db;
        const sourceOutcomes: UpsertOutcome[] = [];
        const result = upsertStartup(txDb, validated.data);
        for (const sourceInput of validated.data.sources ?? []) {
          const s = upsertSource(txDb, sourceInput);
          sourceOutcomes.push(s.outcome);
          linkStartupSource(txDb, result.startup.id, s.source.id);
        }
        return { outcome: result.outcome, sourceOutcomes };
      });
      for (const sourceOutcome of outcome.sourceOutcomes) recordSource(sourceOutcome);
      report.startups[outcome.outcome] += 1;
    } catch (err) {
      report.startups.failed += 1;
      report.errors.push({
        section: 'startups', index, identifier: validated.data.name,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  data.founders.forEach((raw, index) => {
    const validated = founderInputSchema.safeParse(raw);
    if (!validated.success) {
      report.founders.failed += 1;
      report.errors.push({
        section: 'founders', index,
        identifier: (raw as { name?: string })?.name ?? `#${index}`,
        message: formatZodError(validated.error),
      });
      return;
    }
    try {
      const outcome = db.transaction((tx) => {
        const txDb = tx as unknown as Db;
        const sourceOutcomes: UpsertOutcome[] = [];
        const result = upsertFounder(txDb, validated.data);
        for (const sourceInput of validated.data.sources ?? []) {
          const s = upsertSource(txDb, sourceInput);
          sourceOutcomes.push(s.outcome);
          linkFounderSource(txDb, result.founder.id, s.source.id);
        }
        return { outcome: result.outcome, sourceOutcomes };
      });
      for (const sourceOutcome of outcome.sourceOutcomes) recordSource(sourceOutcome);
      report.founders[outcome.outcome] += 1;
    } catch (err) {
      report.founders.failed += 1;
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
        const sourceInput: SourceInput =
          link.source ?? (link.url ? { url: link.url, title: link.title, publisher: link.publisher, source_type: link.source_type } : (null as unknown as SourceInput));
        if (!sourceInput) throw new Error('Source link has neither a source object nor a url.');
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

  return report;
}
