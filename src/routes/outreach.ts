import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import {
  emailDrafts,
  founders,
  meetings,
  outreach,
  outreachActivities,
  startups,
  type Meeting,
  type Outreach,
  type OutreachStatus,
} from '../db/schema.js';
import { nowIso, OUTREACH_STATUSES } from '../db/schema.js';
import { clampLimit, clampPage, paginate, success } from '../lib/envelope.js';
import { AppError, conflict, notFound } from '../lib/errors.js';
import {
  meetingCreateSchema,
  meetingPatchSchema,
  outreachCreateSchema,
  outreachPatchSchema,
  paginationQuerySchema,
} from '../lib/schemas.js';
import type { RouteContext } from './types.js';
import { parseBody, parseQuery } from './helpers.js';

const STAGE_ORDER: OutreachStatus[] = [...OUTREACH_STATUSES];

function getOutreachOr404(ctx: RouteContext, id: string): Outreach {
  const row = ctx.db.select().from(outreach).where(eq(outreach.id, id)).all()[0];
  if (!row) throw notFound('Outreach record');
  return row;
}

function withHistory(ctx: RouteContext, row: Outreach) {
  const history = ctx.db
    .select()
    .from(outreachActivities)
    .where(eq(outreachActivities.outreach_id, row.id))
    .orderBy(outreachActivities.created_at)
    .all();
  return { ...row, activity_history: history };
}

function parseScheduledAt(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', `"scheduled_at" is not a valid date/time: "${value}".`);
  }
  return parsed.toISOString();
}

export function registerOutreachRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/outreach', async (req, reply) => {
    const query = parseQuery(paginationQuerySchema, req.query);
    const page = clampPage(query.page);
    const limit = clampLimit(query.limit);
    if (query.status && !(OUTREACH_STATUSES as readonly string[]).includes(query.status)) {
      throw new AppError(400, 'VALIDATION_ERROR', `Invalid outreach status filter "${query.status}".`);
    }
    let rows = ctx.db.select().from(outreach).orderBy(desc(outreach.updated_at)).all();
    if (query.status) rows = rows.filter((r) => r.status === query.status);
    const total = rows.length;
    const pageRows = rows.slice((page - 1) * limit, page * limit);
    const { meta } = paginate(pageRows, page, limit, total);
    return reply.send(success(pageRows, meta));
  });

  app.post('/api/outreach', async (req, reply) => {
    const body = parseBody(outreachCreateSchema, req.body);

    const founder = ctx.db.select().from(founders).where(eq(founders.id, body.founder_id)).all()[0];
    if (!founder) throw notFound('Founder');

    const startupId = body.startup_id ?? founder.primary_startup_id ?? null;
    if (body.startup_id) {
      const startup = ctx.db.select().from(startups).where(eq(startups.id, body.startup_id)).all()[0];
      if (!startup) throw notFound('Startup');
    }
    if (body.draft_id) {
      const draft = ctx.db.select().from(emailDrafts).where(eq(emailDrafts.id, body.draft_id)).all()[0];
      if (!draft) throw notFound('Email draft');
      if (draft.founder_id !== founder.id) {
        throw new AppError(400, 'VALIDATION_ERROR', 'The draft does not belong to this founder.');
      }
    }

    // One active outreach per founder: an existing non-completed record blocks a new one.
    const existing = ctx.db
      .select()
      .from(outreach)
      .where(eq(outreach.founder_id, founder.id))
      .all()
      .find((r) => r.status !== 'completed');
    if (existing) {
      throw conflict(
        'An active outreach record already exists for this founder. Complete it before creating another.',
        { existing_outreach_id: existing.id, existing_status: existing.status },
      );
    }

    const created = ctx.db.transaction((tx) => {
      const txDb = tx as unknown as RouteContext['db'];
      const now = nowIso();
      const inserted = txDb
        .insert(outreach)
        .values({
          founder_id: founder.id,
          startup_id: startupId,
          draft_id: body.draft_id ?? null,
          status: 'contacted',
          contacted_at: now,
          last_activity_at: now,
          notes: body.notes ?? '',
        })
        .returning()
        .all();
      const row = inserted[0] as Outreach;
      txDb.insert(outreachActivities).values({
        outreach_id: row.id,
        from_status: null,
        to_status: 'contacted',
        notes: body.notes ?? '',
      }).run();
      return row;
    });

    return reply.status(201).send(success(withHistory(ctx, created)));
  });

  app.get('/api/outreach/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    return reply.send(success(withHistory(ctx, getOutreachOr404(ctx, id))));
  });

  app.patch('/api/outreach/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = parseBody(outreachPatchSchema, req.body);
    const row = getOutreachOr404(ctx, id);
    const now = nowIso();

    if (body.status && body.status !== row.status) {
      const fromIndex = STAGE_ORDER.indexOf(row.status);
      const toIndex = STAGE_ORDER.indexOf(body.status);
      if (toIndex !== fromIndex + 1) {
        throw conflict(
          `Invalid outreach transition from "${row.status}" to "${body.status}". Stages must advance one step: contacted → replied → meeting_set → completed.`,
          { from: row.status, to: body.status, allowed_next: STAGE_ORDER[fromIndex + 1] ?? null },
        );
      }
    }

    const updated = ctx.db.transaction((tx) => {
      const txDb = tx as unknown as RouteContext['db'];
      const result = txDb
        .update(outreach)
        .set({
          ...(body.status ? { status: body.status } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          last_activity_at: now,
          updated_at: now,
        })
        .where(eq(outreach.id, row.id))
        .returning()
        .all();
      const updatedRow = result[0] as Outreach;
      txDb.insert(outreachActivities).values({
        outreach_id: row.id,
        from_status: row.status,
        to_status: body.status ?? row.status,
        notes: body.notes ?? '',
      }).run();
      return updatedRow;
    });

    return reply.send(success(withHistory(ctx, updated)));
  });

  // ---- Meetings ---------------------------------------------------------------
  app.get('/api/meetings', async (req, reply) => {
    const query = parseQuery(paginationQuerySchema, req.query);
    const page = clampPage(query.page);
    const limit = clampLimit(query.limit);
    let rows = ctx.db.select().from(meetings).all();
    if (query.status) rows = rows.filter((m) => m.status === query.status);
    if (query.upcoming === 'true') {
      const now = new Date().toISOString();
      rows = rows.filter((m) => m.status === 'scheduled' && m.scheduled_at >= now);
    }
    rows.sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
    const total = rows.length;
    const pageRows = rows.slice((page - 1) * limit, page * limit);
    const { meta } = paginate(pageRows, page, limit, total);
    return reply.send(success(pageRows, meta));
  });

  app.post('/api/meetings', async (req, reply) => {
    const body = parseBody(meetingCreateSchema, req.body);
    const outreachRow = getOutreachOr404(ctx, body.outreach_id);
    if (body.founder_id && body.founder_id !== outreachRow.founder_id) {
      throw new AppError(400, 'VALIDATION_ERROR', 'founder_id does not match the founder on this outreach record.');
    }
    if (outreachRow.status === 'completed') {
      throw conflict('Cannot schedule a meeting for a completed outreach record.');
    }
    const scheduledAt = parseScheduledAt(body.scheduled_at);

    const created: Meeting = ctx.db.transaction((tx) => {
      const txDb = tx as unknown as RouteContext['db'];
      const inserted = txDb
        .insert(meetings)
        .values({
          outreach_id: outreachRow.id,
          founder_id: outreachRow.founder_id,
          title: body.title,
          scheduled_at: scheduledAt,
          meeting_url: body.meeting_url ?? null,
          notes: body.notes ?? '',
          status: body.status ?? 'scheduled',
        })
        .returning()
        .all();
      const meeting = inserted[0] as Meeting;
      // A scheduled meeting is strong evidence the founder replied, so a
      // replied outreach advances to meeting_set (history preserved).
      if (outreachRow.status === 'replied') {
        const now = nowIso();
        txDb
          .update(outreach)
          .set({ status: 'meeting_set', last_activity_at: now, updated_at: now })
          .where(eq(outreach.id, outreachRow.id))
          .run();
        txDb.insert(outreachActivities).values({
          outreach_id: outreachRow.id,
          from_status: 'replied',
          to_status: 'meeting_set',
          notes: `Meeting scheduled: ${meeting.title}`,
        }).run();
      }
      return meeting;
    });

    return reply.status(201).send(success(created));
  });

  app.patch('/api/meetings/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = parseBody(meetingPatchSchema, req.body);
    const existing = ctx.db.select().from(meetings).where(eq(meetings.id, id)).all()[0];
    if (!existing) throw notFound('Meeting');

    const updated = ctx.db
      .update(meetings)
      .set({
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.scheduled_at !== undefined ? { scheduled_at: parseScheduledAt(body.scheduled_at) } : {}),
        ...(body.meeting_url !== undefined ? { meeting_url: body.meeting_url } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      })
      .where(eq(meetings.id, id))
      .returning()
      .all();
    return reply.send(success(updated[0] as Meeting));
  });
}
