import type { FastifyInstance } from 'fastify';
import { profileUpdateSchema } from '../lib/schemas.js';
import { success } from '../lib/envelope.js';
import { AppError, notFound } from '../lib/errors.js';
import { extractPdfText, parseResumeText } from '../services/resumeParser.js';
import { getSingletonProfile, upsertSingletonProfile, type ProfilePatch } from '../services/store.js';
import type { RouteContext } from './types.js';
import { parseBody } from './helpers.js';

const PDF_FIELD_NAMES = new Set(['file', 'resume', 'cv']);

export function registerProfileRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/profile', async (_req, reply) => {
    const profile = getSingletonProfile(ctx.db);
    if (!profile) throw notFound('Candidate profile');
    return reply.send(success(profile));
  });

  app.put('/api/profile', async (req, reply) => {
    const body = parseBody(profileUpdateSchema, req.body);
    const profile = upsertSingletonProfile(ctx.db, body as ProfilePatch);
    return reply.send(success(profile));
  });

  app.post('/api/profile/resume', async (req, reply) => {
    let fileBuffer: Buffer | null = null;
    let filename: string | null = null;

    for await (const part of req.parts()) {
      if (part.type !== 'file') continue;
      if (!PDF_FIELD_NAMES.has(part.fieldname)) {
        await part.toBuffer(); // discard unread file parts so the stream drains
        continue;
      }
      filename = part.filename || 'resume.pdf';
      fileBuffer = await part.toBuffer();
    }

    if (!fileBuffer || !filename) {
      throw new AppError(
        400,
        'NO_FILE',
        "A PDF file upload is required in multipart field \"file\" (aliases: \"resume\", \"cv\").",
      );
    }
    if (fileBuffer.length === 0) {
      throw new AppError(400, 'EMPTY_FILE', 'Uploaded file was empty.');
    }
    const isPdf = fileBuffer.subarray(0, 5).toString('latin1') === '%PDF-';
    if (!isPdf) {
      throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Only PDF resumes are accepted.');
    }

    let resumeText: string;
    try {
      resumeText = await extractPdfText(fileBuffer);
    } catch {
      throw new AppError(400, 'PDF_PARSE_FAILED', 'Could not extract text from the uploaded PDF. The file may be corrupt, encrypted, or image-only (scanned).');
    }

    const extraction = parseResumeText(resumeText);
    const existing = getSingletonProfile(ctx.db);
    const isNew = !existing;

    // The original resume text is always preserved. Suggested fields only
    // fill gaps: user-edited profile values are never overwritten by a
    // later upload, so the profile stays editable independently of the CV.
    const patch: ProfilePatch = { resume_text: resumeText, resume_filename: filename };
    type ScalarField =
      | 'name' | 'email' | 'current_role' | 'education' | 'experience_summary'
      | 'location' | 'professional_summary';
    type ListField = 'skills' | 'technologies' | 'interests' | 'certifications' | 'achievements';
    type ObjectListField = 'employment_history' | 'projects' | 'education_details';
    const fillScalar = (field: ScalarField, value: string | null) => {
      if (!value) return;
      if (!existing || !String(existing[field] ?? '').trim()) patch[field] = value;
    };
    const fillList = (field: ListField, value: string[]) => {
      if (value.length === 0) return;
      if (!existing || existing[field].length === 0) {
        patch[field] = value;
      }
    };
    const fillObjectList = (field: ObjectListField, value: unknown[]) => {
      if (value.length === 0) return;
      if (!existing || existing[field].length === 0) {
        (patch as Record<string, unknown>)[field] = value;
      }
    };
    fillScalar('name', extraction.name);
    fillScalar('email', extraction.email);
    fillScalar('current_role', extraction.current_role);
    fillScalar('education', extraction.education);
    fillScalar('experience_summary', extraction.experience_summary);
    fillScalar('location', extraction.location);
    fillScalar('professional_summary', extraction.professional_summary);
    fillList('skills', extraction.skills);
    fillList('technologies', extraction.technologies);
    fillList('interests', extraction.interests);
    fillList('certifications', extraction.certifications);
    fillList('achievements', extraction.achievements);
    fillObjectList('employment_history', extraction.employment_history);
    fillObjectList('projects', extraction.projects);
    fillObjectList('education_details', extraction.education_details);

    const profile = upsertSingletonProfile(ctx.db, patch);

    return reply.status(isNew ? 201 : 200).send(
      success({
        profile,
        extraction,
        resume_filename: filename,
        note: 'Extraction is heuristic and may be incomplete. Review the suggestions, then save corrections via PUT /api/profile. Fields that already had values were left unchanged.',
      }),
    );
  });
}
