import { integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { InferSelectModel } from 'drizzle-orm';

export const nowIso = (): string => new Date().toISOString();
export const newId = (): string => crypto.randomUUID();

export const EMAIL_STATUSES = [
  'unknown',
  'publicly_published',
  'pattern_inferred',
  'verified',
  'invalid',
] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const DRAFT_STATUSES = ['generated', 'edited', 'approved', 'test_sent'] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const OUTREACH_STATUSES = ['contacted', 'replied', 'meeting_set', 'completed'] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

export const MEETING_STATUSES = ['scheduled', 'completed', 'cancelled'] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

/** JSON evidence reference stored on matches and drafts. */
export interface EvidenceReference {
  kind: 'candidate' | 'founder' | 'startup' | 'source';
  id?: string | null;
  field: string;
  value: string;
  url?: string | null;
}

export type ScoreBreakdown = Record<string, unknown>;

/** Structured candidate entities extracted from a resume (see resumeParser). */
export interface EmploymentRecord {
  role: string | null;
  organization: string | null;
  dates: string | null;
  description: string | null;
}

export interface ProjectRecord {
  name: string | null;
  description: string | null;
  technologies: string[];
}

export interface EducationRecord {
  institution: string | null;
  degree: string | null;
  specialization: string | null;
  dates: string | null;
  cgpa: string | null;
}

/**
 * Single-user first: there is logically one candidate profile, but the row
 * carries an id like every other entity so a future user_id column can be
 * added without reshaping the schema.
 */
export const candidateProfiles = sqliteTable('candidate_profiles', {
  id: text('id').primaryKey().$defaultFn(newId),
  name: text('name').notNull().default(''),
  email: text('email').notNull().default(''),
  current_role: text('current_role').notNull().default(''),
  education: text('education').notNull().default(''),
  experience_summary: text('experience_summary').notNull().default(''),
  skills: text('skills', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  technologies: text('technologies', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  interests: text('interests', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  preferred_company_stages: text('preferred_company_stages', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .$defaultFn(() => []),
  preferred_industries: text('preferred_industries', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .$defaultFn(() => []),
  preferred_locations: text('preferred_locations', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .$defaultFn(() => []),
  // Semantic resume fields (structured extraction). The legacy text fields
  // above (education, experience_summary) are kept for backward
  // compatibility: `education` mirrors a synthesized line per entry, and
  // `experience_summary` mirrors the professional summary when present.
  location: text('location'),
  professional_summary: text('professional_summary').notNull().default(''),
  employment_history: text('employment_history', { mode: 'json' })
    .$type<EmploymentRecord[]>()
    .notNull()
    .$defaultFn(() => []),
  projects: text('projects', { mode: 'json' }).$type<ProjectRecord[]>().notNull().$defaultFn(() => []),
  education_details: text('education_details', { mode: 'json' })
    .$type<EducationRecord[]>()
    .notNull()
    .$defaultFn(() => []),
  certifications: text('certifications', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  achievements: text('achievements', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  resume_text: text('resume_text').notNull().default(''),
  resume_filename: text('resume_filename'),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
  updated_at: text('updated_at').notNull().$defaultFn(nowIso).$onUpdate(nowIso),
});

export const startups = sqliteTable('startups', {
  id: text('id').primaryKey().$defaultFn(newId),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  website: text('website'),
  domain: text('domain').unique(),
  description: text('description'),
  industry: text('industry'),
  stage: text('stage'),
  headquarters: text('headquarters'),
  locations: text('locations', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  technologies: text('technologies', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  hiring_signals: text('hiring_signals', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  size: text('size'),
  founded_year: integer('founded_year'),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
  updated_at: text('updated_at').notNull().$defaultFn(nowIso).$onUpdate(nowIso),
});

export const founders = sqliteTable('founders', {
  id: text('id').primaryKey().$defaultFn(newId),
  name: text('name').notNull(),
  designation: text('designation'),
  bio: text('bio'),
  linkedin_url: text('linkedin_url').unique(),
  email: text('email'),
  email_status: text('email_status').$type<EmailStatus>().notNull().default('unknown'),
  location: text('location'),
  experience: text('experience'),
  education: text('education'),
  skills: text('skills', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
  primary_startup_id: text('primary_startup_id').references(() => startups.id, {
    onDelete: 'set null',
  }),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
  updated_at: text('updated_at').notNull().$defaultFn(nowIso).$onUpdate(nowIso),
});

export const sources = sqliteTable('sources', {
  id: text('id').primaryKey().$defaultFn(newId),
  url: text('url').notNull().unique(),
  title: text('title'),
  publisher: text('publisher'),
  source_type: text('source_type').notNull().default('webpage'),
  accessed_at: text('accessed_at').notNull().$defaultFn(nowIso),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
});

export const startupSources = sqliteTable(
  'startup_sources',
  {
    id: text('id').primaryKey().$defaultFn(newId),
    startup_id: text('startup_id')
      .notNull()
      .references(() => startups.id, { onDelete: 'cascade' }),
    source_id: text('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    created_at: text('created_at').notNull().$defaultFn(nowIso),
  },
  (t) => [uniqueIndex('startup_sources_pair_unique').on(t.startup_id, t.source_id)],
);

export const founderSources = sqliteTable(
  'founder_sources',
  {
    id: text('id').primaryKey().$defaultFn(newId),
    founder_id: text('founder_id')
      .notNull()
      .references(() => founders.id, { onDelete: 'cascade' }),
    source_id: text('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    created_at: text('created_at').notNull().$defaultFn(nowIso),
  },
  (t) => [uniqueIndex('founder_sources_pair_unique').on(t.founder_id, t.source_id)],
);

export const matches = sqliteTable(
  'matches',
  {
    id: text('id').primaryKey().$defaultFn(newId),
    candidate_profile_id: text('candidate_profile_id')
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: 'cascade' }),
    founder_id: text('founder_id')
      .notNull()
      .references(() => founders.id, { onDelete: 'cascade' }),
    startup_id: text('startup_id').references(() => startups.id, { onDelete: 'set null' }),
    overall_score: real('overall_score').notNull(),
    score_breakdown: text('score_breakdown', { mode: 'json' })
      .$type<ScoreBreakdown>()
      .notNull()
      .$defaultFn(() => ({})),
    match_reasons: text('match_reasons', { mode: 'json' }).$type<string[]>().notNull().$defaultFn(() => []),
    evidence_references: text('evidence_references', { mode: 'json' })
      .$type<EvidenceReference[]>()
      .notNull()
      .$defaultFn(() => []),
    computed_at: text('computed_at').notNull().$defaultFn(nowIso),
  },
  (t) => [
    uniqueIndex('matches_candidate_founder_startup_unique').on(
      t.candidate_profile_id,
      t.founder_id,
      t.startup_id,
    ),
  ],
);

export const emailDrafts = sqliteTable('email_drafts', {
  id: text('id').primaryKey().$defaultFn(newId),
  founder_id: text('founder_id')
    .notNull()
    .references(() => founders.id, { onDelete: 'cascade' }),
  startup_id: text('startup_id').references(() => startups.id, { onDelete: 'set null' }),
  subject: text('subject').notNull().default(''),
  body: text('body').notNull().default(''),
  personalization_evidence: text('personalization_evidence', { mode: 'json' })
    .$type<EvidenceReference[]>()
    .notNull()
    .$defaultFn(() => []),
  status: text('status').$type<DraftStatus>().notNull().default('generated'),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
  updated_at: text('updated_at').notNull().$defaultFn(nowIso).$onUpdate(nowIso),
});

export const outreach = sqliteTable('outreach', {
  id: text('id').primaryKey().$defaultFn(newId),
  founder_id: text('founder_id')
    .notNull()
    .references(() => founders.id, { onDelete: 'cascade' }),
  startup_id: text('startup_id').references(() => startups.id, { onDelete: 'set null' }),
  draft_id: text('draft_id').references(() => emailDrafts.id, { onDelete: 'set null' }),
  status: text('status').$type<OutreachStatus>().notNull().default('contacted'),
  contacted_at: text('contacted_at').notNull().$defaultFn(nowIso),
  last_activity_at: text('last_activity_at').notNull().$defaultFn(nowIso),
  notes: text('notes').notNull().default(''),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
  updated_at: text('updated_at').notNull().$defaultFn(nowIso).$onUpdate(nowIso),
});

/** Append-only activity history for outreach transitions. */
export const outreachActivities = sqliteTable('outreach_activities', {
  id: text('id').primaryKey().$defaultFn(newId),
  outreach_id: text('outreach_id')
    .notNull()
    .references(() => outreach.id, { onDelete: 'cascade' }),
  from_status: text('from_status').$type<OutreachStatus>(),
  to_status: text('to_status').$type<OutreachStatus>().notNull(),
  notes: text('notes').notNull().default(''),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
});

export const meetings = sqliteTable('meetings', {
  id: text('id').primaryKey().$defaultFn(newId),
  outreach_id: text('outreach_id')
    .notNull()
    .references(() => outreach.id, { onDelete: 'cascade' }),
  founder_id: text('founder_id')
    .notNull()
    .references(() => founders.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  scheduled_at: text('scheduled_at').notNull(),
  meeting_url: text('meeting_url'),
  notes: text('notes').notNull().default(''),
  status: text('status').$type<MeetingStatus>().notNull().default('scheduled'),
  created_at: text('created_at').notNull().$defaultFn(nowIso),
});

export type Db = ReturnType<typeof import('./client.js').createDb>['db'];
export type CandidateProfile = InferSelectModel<typeof candidateProfiles>;
export type Startup = InferSelectModel<typeof startups>;
export type Founder = InferSelectModel<typeof founders>;
export type Source = InferSelectModel<typeof sources>;
export type Match = InferSelectModel<typeof matches>;
export type EmailDraft = InferSelectModel<typeof emailDrafts>;
export type Outreach = InferSelectModel<typeof outreach>;
export type OutreachActivity = InferSelectModel<typeof outreachActivities>;
export type Meeting = InferSelectModel<typeof meetings>;
