import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { founders, startups, type Founder, type Startup } from '../db/schema.js';
import { clampLimit, clampPage, paginate, success } from '../lib/envelope.js';
import { notFound } from '../lib/errors.js';
import { discoverQuerySchema, paginationQuerySchema } from '../lib/schemas.js';
import { computeMatch, type MatchResult } from '../services/matching.js';
import {
  getRelatedSources,
  getSingletonProfile,
  getSourcesForFounder,
  getSourcesForStartup,
  getStartupById,
  persistMatch,
} from '../services/store.js';
import type { RouteContext } from './types.js';
import { parseQuery } from './helpers.js';

function includesCI(haystack: string | null | undefined, needle: string | undefined): boolean {
  if (!needle) return true;
  if (!haystack) return false;
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function locationMatches(founder: Founder, startup: Startup | null, needle: string | undefined): boolean {
  if (!needle) return true;
  const candidates = [
    founder.location ?? '',
    startup?.headquarters ?? '',
    ...(startup?.locations ?? []),
  ];
  return candidates.some((c) => c.toLowerCase().includes(needle.toLowerCase()));
}

interface DiscoverItem {
  founder: Founder;
  startup: Startup | null;
  sources: ReturnType<typeof getRelatedSources>;
  match: (MatchResult & { id: string | null; computed_at: string | null }) | null;
}

export function registerDiscoverRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/founders', async (req, reply) => {
    const query = parseQuery(paginationQuerySchema, req.query);
    const page = clampPage(query.page);
    const limit = clampLimit(query.limit);
    const all = ctx.db.select().from(founders).all();
    const sliced = all.slice((page - 1) * limit, page * limit);
    const data = sliced.map((founder) => ({
      founder,
      startup: getStartupById(ctx.db, founder.primary_startup_id),
    }));
    const { data: pageData, meta } = paginate(data, page, limit, all.length);
    void pageData;
    return reply.send(success(data, meta));
  });

  app.get('/api/discover', async (req, reply) => {
    const query = parseQuery(discoverQuerySchema, req.query);
    const page = clampPage(query.page);
    const limit = clampLimit(query.limit);
    const minScore = query.min_score ?? 0;

    const allFounders = ctx.db.select().from(founders).all();
    const candidate = getSingletonProfile(ctx.db);

    const items: DiscoverItem[] = [];
    for (const founder of allFounders) {
      const startup = getStartupById(ctx.db, founder.primary_startup_id);

      if (query.industry && !includesCI(startup?.industry, query.industry)) continue;
      if (query.stage && !includesCI(startup?.stage, query.stage)) continue;
      if (!locationMatches(founder, startup, query.location)) continue;
      if (query.search) {
        const haystacks = [
          founder.name, founder.designation ?? '', founder.bio ?? '', founder.location ?? '',
          ...founder.skills,
          startup?.name ?? '', startup?.industry ?? '', startup?.description ?? '',
          startup?.headquarters ?? '', ...(startup?.technologies ?? []), ...(startup?.locations ?? []),
        ];
        if (!haystacks.some((h) => h.toLowerCase().includes((query.search as string).toLowerCase()))) continue;
      }

      const sources = getRelatedSources(ctx.db, founder, startup);
      let match: DiscoverItem['match'] = null;
      if (candidate) {
        const result = computeMatch(candidate, founder, startup, {
          weights: ctx.weights,
          founderSources: getSourcesForFounder(ctx.db, founder.id),
          startupSources: startup ? getSourcesForStartup(ctx.db, startup.id) : [],
        });
        const persisted = persistMatch(ctx.db, candidate.id, founder.id, startup?.id ?? null, result);
        match = { ...result, id: persisted.id, computed_at: persisted.computed_at };
      }

      items.push({ founder, startup, sources, match });
    }

    const scored = items.filter((i) => (i.match?.overall_score ?? 0) >= minScore);
    scored.sort((a, b) => {
      if (query.sort === 'name') return a.founder.name.localeCompare(b.founder.name);
      const byScore = (b.match?.overall_score ?? 0) - (a.match?.overall_score ?? 0);
      if (byScore !== 0) return byScore;
      return a.founder.name.localeCompare(b.founder.name);
    });

    const total = scored.length;
    const pageItems = scored.slice((page - 1) * limit, page * limit);
    const { meta } = paginate(pageItems, page, limit, total);
    return reply.send(success(pageItems, meta));
  });

  app.get('/api/founders/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const founder = ctx.db.select().from(founders).where(eq(founders.id, id)).all()[0];
    if (!founder) throw notFound('Founder');
    const startup = founder.primary_startup_id
      ? ctx.db.select().from(startups).where(eq(startups.id, founder.primary_startup_id)).all()[0] ?? null
      : null;

    const founderSources = getSourcesForFounder(ctx.db, founder.id);
    const startupSources = startup ? getSourcesForStartup(ctx.db, startup.id) : [];
    const sources = getRelatedSources(ctx.db, founder, startup);

    const candidate = getSingletonProfile(ctx.db);
    let match: (MatchResult & { id: string | null; computed_at: string | null }) | null = null;
    if (candidate) {
      const result = computeMatch(candidate, founder, startup, {
        weights: ctx.weights,
        founderSources,
        startupSources,
      });
      const persisted = persistMatch(ctx.db, candidate.id, founder.id, startup?.id ?? null, result);
      match = { ...result, id: persisted.id, computed_at: persisted.computed_at };
    }

    return reply.send(
      success({
        founder,
        startup,
        sources,
        founder_sources: founderSources,
        startup_sources: startupSources,
        match,
      }),
    );
  });
}
