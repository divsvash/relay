import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  emailDrafts,
  founders,
  matches,
  meetings,
  outreach,
  outreachActivities,
  startups,
  type OutreachStatus,
} from '../db/schema.js';
import { OUTREACH_STATUSES } from '../db/schema.js';
import { success } from '../lib/envelope.js';
import { computeMatch } from '../services/matching.js';
import {
  getSingletonProfile,
  getSourcesForFounder,
  getSourcesForStartup,
  getStartupById,
  persistMatch,
} from '../services/store.js';
import type { RouteContext } from './types.js';

const MATCH_THRESHOLD = 60;

export function registerDashboardRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/dashboard', async (_req, reply) => {
    const allFounders = ctx.db.select().from(founders).all();
    const allStartups = ctx.db.select().from(startups).all();
    const allDrafts = ctx.db.select().from(emailDrafts).all();
    const allOutreach = ctx.db.select().from(outreach).all();
    const allMeetings = ctx.db.select().from(meetings).all();
    const allActivities = ctx.db.select().from(outreachActivities).all();

    // Refresh persisted matches so "matches available" reflects current data.
    const candidate = getSingletonProfile(ctx.db);
    if (candidate) {
      for (const founder of allFounders) {
        const startup = getStartupById(ctx.db, founder.primary_startup_id);
        const result = computeMatch(candidate, founder, startup, {
          weights: ctx.weights,
          founderSources: getSourcesForFounder(ctx.db, founder.id),
          startupSources: startup ? getSourcesForStartup(ctx.db, startup.id) : [],
        });
        persistMatch(ctx.db, candidate.id, founder.id, startup?.id ?? null, result);
      }
    }

    const matchRows = candidate
      ? ctx.db.select().from(matches).where(eq(matches.candidate_profile_id, candidate.id)).all()
      : [];
    const matchesAvailable = matchRows.filter((m) => m.overall_score >= MATCH_THRESHOLD).length;

    const outreachByStatus = Object.fromEntries(
      OUTREACH_STATUSES.map((s) => [s, allOutreach.filter((o) => o.status === s).length]),
    ) as Record<OutreachStatus, number>;

    const nowIsoStr = new Date().toISOString();
    const upcoming = allMeetings
      .filter((m) => m.status === 'scheduled' && m.scheduled_at >= nowIsoStr)
      .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));

    const recentActivity = [
      ...allActivities.map((a) => ({
        type: 'outreach_activity' as const,
        id: a.id,
        outreach_id: a.outreach_id,
        from_status: a.from_status,
        to_status: a.to_status,
        message: a.notes || `Outreach moved to ${a.to_status}`,
        created_at: a.created_at,
      })),
      ...allDrafts.map((d) => ({
        type: 'draft' as const,
        id: d.id,
        founder_id: d.founder_id,
        from_status: null,
        to_status: d.status,
        message: `Draft ${d.status}: ${d.subject}`,
        created_at: d.created_at,
      })),
      ...allMeetings.map((m) => ({
        type: 'meeting' as const,
        id: m.id,
        founder_id: m.founder_id,
        from_status: null,
        to_status: m.status,
        message: `Meeting "${m.title}" scheduled for ${m.scheduled_at}`,
        created_at: m.created_at,
      })),
    ]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 10);

    return reply.send(
      success({
        total_founders_discovered: allFounders.length,
        total_startups: allStartups.length,
        matches_available: matchesAvailable,
        match_threshold: MATCH_THRESHOLD,
        drafts_generated: allDrafts.length,
        drafts_awaiting_review: allDrafts.filter((d) => d.status === 'generated' || d.status === 'edited').length,
        outreach_by_status: outreachByStatus,
        upcoming_meetings: upcoming.slice(0, 10),
        upcoming_meetings_count: upcoming.length,
        recent_activity: recentActivity,
      }),
    );
  });
}
