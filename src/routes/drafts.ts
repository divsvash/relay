import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import {
  candidateProfiles,
  emailDrafts,
  founders,
  startups,
  type DraftStatus,
  type EmailDraft,
} from '../db/schema.js';
import { nowIso } from '../db/schema.js';
import { clampLimit, clampPage, paginate, success } from '../lib/envelope.js';
import { AppError, conflict, notFound, unprocessable } from '../lib/errors.js';
import {
  draftPatchSchema,
  generateDraftSchema,
  paginationQuerySchema,
  testSendSchema,
} from '../lib/schemas.js';
import { DRAFT_STATUSES } from '../db/schema.js';
import { getSourcesForFounder, getSourcesForStartup } from '../services/store.js';
import type { RouteContext } from './types.js';
import { parseBody, parseQuery } from './helpers.js';

const ALLOWED_TRANSITIONS: Record<DraftStatus, DraftStatus[]> = {
  generated: ['edited', 'approved'],
  edited: ['approved'],
  approved: [],
  test_sent: [],
};

function getDraftOr404(ctx: RouteContext, id: string): EmailDraft {
  const draft = ctx.db.select().from(emailDrafts).where(eq(emailDrafts.id, id)).all()[0];
  if (!draft) throw notFound('Email draft');
  return draft;
}

export function registerDraftRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post('/api/drafts/generate', async (req, reply) => {
    const body = parseBody(generateDraftSchema, req.body);

    const candidate = ctx.db
      .select()
      .from(candidateProfiles)
      .where(eq(candidateProfiles.id, body.candidate_profile_id))
      .all()[0];
    if (!candidate) throw notFound('Candidate profile');

    const founder = ctx.db.select().from(founders).where(eq(founders.id, body.founder_id)).all()[0];
    if (!founder) throw notFound('Founder');

    const startup = founder.primary_startup_id
      ? ctx.db.select().from(startups).where(eq(startups.id, founder.primary_startup_id)).all()[0] ?? null
      : null;

    const result = ctx.emailGenerator.generate({
      candidate,
      founder,
      startup,
      founderSources: getSourcesForFounder(ctx.db, founder.id),
      startupSources: startup ? getSourcesForStartup(ctx.db, startup.id) : [],
    });

    if (!result.ok) {
      throw unprocessable(
        'INSUFFICIENT_EVIDENCE',
        'Insufficient evidence to generate a personalised email. No personalisation was invented; add candidate experience/skills or sourced startup/founder facts and try again.',
        { gaps: result.gaps, coverage_percent: result.match.coverage_percent },
      );
    }

    const inserted = ctx.db
      .insert(emailDrafts)
      .values({
        founder_id: founder.id,
        startup_id: startup?.id ?? null,
        subject: result.email.subject,
        body: result.email.body,
        personalization_evidence: result.email.personalization_evidence,
        status: 'generated',
      })
      .returning()
      .all();
    const draft = inserted[0] as EmailDraft;
    return reply.status(201).send(success({ ...draft, match: result.email.match }));
  });

  app.get('/api/drafts', async (req, reply) => {
    const query = parseQuery(paginationQuerySchema, req.query);
    const page = clampPage(query.page);
    const limit = clampLimit(query.limit);
    if (query.status && !(DRAFT_STATUSES as readonly string[]).includes(query.status)) {
      throw new AppError(400, 'VALIDATION_ERROR', `Invalid draft status filter "${query.status}".`);
    }
    let rows = ctx.db.select().from(emailDrafts).orderBy(desc(emailDrafts.created_at)).all();
    if (query.status) rows = rows.filter((d) => d.status === query.status);
    const total = rows.length;
    const pageRows = rows.slice((page - 1) * limit, page * limit);
    const { meta } = paginate(pageRows, page, limit, total);
    return reply.send(success(pageRows, meta));
  });

  app.get('/api/drafts/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    return reply.send(success(getDraftOr404(ctx, id)));
  });

  app.patch('/api/drafts/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = parseBody(draftPatchSchema, req.body);
    const draft = getDraftOr404(ctx, id);

    if (body.status && body.status !== draft.status) {
      const allowed = ALLOWED_TRANSITIONS[draft.status] ?? [];
      if (!allowed.includes(body.status)) {
        throw conflict(
          `Invalid draft status transition from "${draft.status}" to "${body.status}".`,
          { from: draft.status, to: body.status, allowed },
        );
      }
    }

    const editingContent = body.subject !== undefined || body.body !== undefined;
    if (editingContent && draft.status === 'test_sent') {
      throw conflict('A test-sent draft cannot be edited. Generate a new draft instead.');
    }

    let nextStatus: DraftStatus = draft.status;
    if (body.status) nextStatus = body.status;
    else if (editingContent) nextStatus = 'edited';

    const updated = ctx.db
      .update(emailDrafts)
      .set({
        ...(body.subject !== undefined ? { subject: body.subject } : {}),
        ...(body.body !== undefined ? { body: body.body } : {}),
        status: nextStatus,
        updated_at: nowIso(),
      })
      .where(eq(emailDrafts.id, draft.id))
      .returning()
      .all();
    return reply.send(success(updated[0] as EmailDraft));
  });

  const testSendHandler = async (req: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    const { id } = req.params as { id: string };
    const body = parseBody(testSendSchema, req.body ?? {});
    const draft = getDraftOr404(ctx, id);

    // Recipient restriction is enforced before anything else: the only
    // permitted recipient is the server-configured TEST_EMAIL. Real founder
    // addresses are always refused, whatever SMTP configuration exists.
    if (body.recipient && ctx.config.testEmail &&
      body.recipient.trim().toLowerCase() !== ctx.config.testEmail.trim().toLowerCase()) {
      throw new AppError(403, 'TEST_RECIPIENT_ONLY', 'Test email can only be sent to the TEST_EMAIL address configured on the server.');
    }
    if (!ctx.config.testEmail || !ctx.mailer.isConfigured()) {
      throw new AppError(
        503,
        'SMTP_NOT_CONFIGURED',
        'SMTP is not configured. Set SMTP_HOST, SMTP_FROM and TEST_EMAIL on the server to enable test sending; the draft has been retained.',
      );
    }
    if (draft.status !== 'approved' && draft.status !== 'test_sent') {
      throw conflict(
        `Only an approved draft can be test-sent (current status: "${draft.status}"). Approve the draft first.`,
      );
    }

    try {
      await ctx.mailer.sendTestEmail({
        to: body.recipient ?? ctx.config.testEmail,
        subject: draft.subject,
        body: draft.body,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(502, 'SMTP_SEND_FAILED', 'The test email could not be sent by the configured SMTP server; the draft has been retained.');
    }

    const updated = ctx.db
      .update(emailDrafts)
      .set({ status: 'test_sent', updated_at: nowIso() })
      .where(eq(emailDrafts.id, draft.id))
      .returning()
      .all();
    return reply.send(success({ ...(updated[0] as EmailDraft), sent_to: ctx.config.testEmail, test_only: true }));
  };

  app.post('/api/drafts/:id/test-send', testSendHandler);
  app.post('/api/drafts/:id/send-test', testSendHandler);
}
