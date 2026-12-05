import { z } from 'zod';
import { DRAFT_STATUSES, EMAIL_STATUSES, MEETING_STATUSES, OUTREACH_STATUSES } from '../db/schema.js';

const nullableText = (max: number) => z.string().max(max).nullable().optional();

export const employmentRecordSchema = z.object({
  role: nullableText(200),
  organization: nullableText(300),
  dates: nullableText(100),
  description: nullableText(5000),
});

export const projectRecordSchema = z.object({
  name: nullableText(300),
  description: nullableText(5000),
  technologies: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
});

export const educationRecordSchema = z.object({
  institution: nullableText(300),
  degree: nullableText(200),
  specialization: nullableText(200),
  dates: nullableText(100),
  cgpa: nullableText(50),
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  email: z.email().or(z.literal('')).optional(),
  current_role: z.string().max(500).optional(),
  education: z.string().max(5000).optional(),
  experience_summary: z.string().max(10000).optional(),
  location: z.string().max(200).nullable().optional(),
  professional_summary: z.string().max(10000).optional(),
  employment_history: z.array(employmentRecordSchema).max(100).optional(),
  projects: z.array(projectRecordSchema).max(100).optional(),
  education_details: z.array(educationRecordSchema).max(50).optional(),
  certifications: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
  achievements: z.array(z.string().trim().min(1).max(500)).max(100).optional(),
  skills: z.array(z.string().trim().min(1).max(100)).max(200).optional(),
  technologies: z.array(z.string().trim().min(1).max(100)).max(200).optional(),
  interests: z.array(z.string().trim().min(1).max(100)).max(200).optional(),
  preferred_company_stages: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  preferred_industries: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  preferred_locations: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  resume_text: z.string().max(200000).optional(),
  resume_filename: z.string().max(300).nullable().optional(),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

export const discoverQuerySchema = z.object({
  search: z.string().max(200).optional(),
  industry: z.string().max(100).optional(),
  stage: z.string().max(100).optional(),
  location: z.string().max(100).optional(),
  min_score: z.coerce.number().min(0).max(100).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  sort: z.enum(['relevance', 'score', 'name']).optional().default('relevance'),
});
export type DiscoverQuery = z.infer<typeof discoverQuerySchema>;

export const generateDraftSchema = z.object({
  founder_id: z.string().min(1),
  candidate_profile_id: z.string().min(1),
});
export type GenerateDraftInput = z.infer<typeof generateDraftSchema>;

export const draftPatchSchema = z
  .object({
    subject: z.string().max(500).optional(),
    body: z.string().max(20000).optional(),
    status: z.enum(DRAFT_STATUSES).optional(),
  })
  .refine((v) => v.subject !== undefined || v.body !== undefined || v.status !== undefined, {
    message: 'At least one of subject, body or status must be provided.',
  });

export const testSendSchema = z.object({
  recipient: z.email().optional(),
});

export const outreachCreateSchema = z.object({
  founder_id: z.string().min(1),
  startup_id: z.string().min(1).optional(),
  draft_id: z.string().min(1).optional(),
  notes: z.string().max(5000).optional(),
});

export const outreachPatchSchema = z
  .object({
    status: z.enum(OUTREACH_STATUSES).optional(),
    notes: z.string().max(5000).optional(),
  })
  .refine((v) => v.status !== undefined || v.notes !== undefined, {
    message: 'At least one of status or notes must be provided.',
  });

export const meetingCreateSchema = z.object({
  outreach_id: z.string().min(1),
  founder_id: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(300),
  scheduled_at: z.string().datetime({ offset: true }).or(z.string().min(1)),
  meeting_url: z.url().optional(),
  notes: z.string().max(5000).optional(),
  status: z.enum(MEETING_STATUSES).optional(),
});

export const meetingPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    scheduled_at: z.string().min(1).optional(),
    meeting_url: z.url().nullable().optional(),
    notes: z.string().max(5000).optional(),
    status: z.enum(MEETING_STATUSES).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field must be provided.',
  });

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  status: z.string().max(50).optional(),
  upcoming: z.enum(['true', 'false']).optional(),
});

export { EMAIL_STATUSES };
