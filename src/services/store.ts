import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  candidateProfiles,
  founderSources,
  founders,
  matches,
  sources,
  startupSources,
  startups,
  type CandidateProfile,
  type Founder,
  type Match,
  type Source,
  type Startup,
} from '../db/schema.js';
import { nowIso } from '../db/schema.js';
import type { MatchResult } from './matching.js';

export function getSingletonProfile(db: Db): CandidateProfile | null {
  const rows = db.select().from(candidateProfiles).orderBy(candidateProfiles.created_at).all();
  return rows[0] ?? null;
}

export type ProfilePatch = Partial<
  Pick<
    CandidateProfile,
    | 'name' | 'email' | 'current_role' | 'education' | 'experience_summary'
    | 'location' | 'professional_summary' | 'employment_history' | 'projects'
    | 'education_details' | 'certifications' | 'achievements'
    | 'skills' | 'technologies' | 'interests' | 'preferred_company_stages'
    | 'preferred_industries' | 'preferred_locations' | 'resume_text' | 'resume_filename'
  >
>;

export function upsertSingletonProfile(db: Db, patch: ProfilePatch): CandidateProfile {
  const existing = getSingletonProfile(db);
  const values: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) values[k] = v;
  }
  if (!existing) {
    const inserted = db
      .insert(candidateProfiles)
      .values(values as Partial<CandidateProfile>)
      .returning()
      .all();
    return inserted[0] as CandidateProfile;
  }
  if (Object.keys(values).length === 0) return existing;
  const updated = db
    .update(candidateProfiles)
    .set({ ...(values as Partial<CandidateProfile>), updated_at: nowIso() })
    .where(eq(candidateProfiles.id, existing.id))
    .returning()
    .all();
  return (updated[0] ?? existing) as CandidateProfile;
}

export function getStartupById(db: Db, id: string | null | undefined): Startup | null {
  if (!id) return null;
  return db.select().from(startups).where(eq(startups.id, id)).all()[0] ?? null;
}

export function getFounderById(db: Db, id: string): Founder | null {
  return db.select().from(founders).where(eq(founders.id, id)).all()[0] ?? null;
}

export function getSourcesForStartup(db: Db, startupId: string): Source[] {
  const links = db.select().from(startupSources).where(eq(startupSources.startup_id, startupId)).all();
  if (links.length === 0) return [];
  const ids = new Set(links.map((l) => l.source_id));
  return db.select().from(sources).all().filter((s) => ids.has(s.id));
}

export function getSourcesForFounder(db: Db, founderId: string): Source[] {
  const links = db.select().from(founderSources).where(eq(founderSources.founder_id, founderId)).all();
  if (links.length === 0) return [];
  const ids = new Set(links.map((l) => l.source_id));
  return db.select().from(sources).all().filter((s) => ids.has(s.id));
}

/** All sources tied to either the founder or their primary startup. */
export function getRelatedSources(db: Db, founder: Founder, startup: Startup | null): Source[] {
  const founderSourcesList = getSourcesForFounder(db, founder.id);
  const startupSourcesList = startup ? getSourcesForStartup(db, startup.id) : [];
  const byId = new Map<string, Source>();
  for (const s of [...founderSourcesList, ...startupSourcesList]) byId.set(s.id, s);
  return [...byId.values()];
}

/** Creates or refreshes the persisted Match row for a computed result. */
export function persistMatch(
  db: Db,
  candidateProfileId: string,
  founderId: string,
  startupId: string | null,
  result: MatchResult,
): Match {
  const computedAt = nowIso();
  const conditions = [
    eq(matches.candidate_profile_id, candidateProfileId),
    eq(matches.founder_id, founderId),
    startupId === null ? eq(matches.startup_id, '') : eq(matches.startup_id, startupId),
  ];
  // startup_id is nullable; '' never matches a real id, so fall back to a
  // scan when startupId is null.
  let existing: Match | undefined;
  if (startupId === null) {
    existing = db
      .select()
      .from(matches)
      .where(and(eq(matches.candidate_profile_id, candidateProfileId), eq(matches.founder_id, founderId)))
      .all()
      .find((m) => m.startup_id === null);
  } else {
    existing = db.select().from(matches).where(and(...conditions)).all()[0];
  }

  const fields = {
    overall_score: result.overall_score,
    score_breakdown: result.score_breakdown,
    match_reasons: result.match_reasons,
    evidence_references: result.evidence_references,
    computed_at: computedAt,
  };

  if (!existing) {
    const inserted = db
      .insert(matches)
      .values({ candidate_profile_id: candidateProfileId, founder_id: founderId, startup_id: startupId, ...fields })
      .returning()
      .all();
    return inserted[0] as Match;
  }
  const updated = db.update(matches).set(fields).where(eq(matches.id, existing.id)).returning().all();
  return (updated[0] ?? existing) as Match;
}

export function getPersistedMatch(db: Db, candidateProfileId: string, founderId: string): Match | null {
  const rows = db
    .select()
    .from(matches)
    .where(and(eq(matches.candidate_profile_id, candidateProfileId), eq(matches.founder_id, founderId)))
    .all();
  return rows[0] ?? null;
}
