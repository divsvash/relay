import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeApp, sampleImportData, strongProfile, type TestHarness } from './helpers.js';

describe('discover + founder detail', () => {
  let harness: TestHarness;
  let candidateId: string;
  let priyaId: string;

  beforeEach(async () => {
    harness = await makeApp({ seed: sampleImportData() });
    const profile = await harness.app.inject({ method: 'PUT', url: '/api/profile', payload: strongProfile });
    candidateId = profile.json().data.id as string;
  });
  afterEach(async () => {
    await harness.cleanup();
  });

  it('ranks the strong match first, persists matches, and supports filters + pagination', async () => {
    const all = await harness.app.inject({ method: 'GET', url: '/api/discover' });
    expect(all.statusCode).toBe(200);
    const body = all.json();
    expect(body.meta.total).toBe(2);
    expect(body.data[0].founder.name).toBe('Priya Nair');
    expect(body.data[0].match.overall_score).toBeGreaterThan(70);
    expect(body.data[0].match.coverage_percent).toBeGreaterThan(0);
    expect(body.data[0].match.match_reasons.length).toBeGreaterThan(0);
    priyaId = body.data[0].founder.id as string;

    const fintech = await harness.app.inject({ method: 'GET', url: '/api/discover?industry=Fintech' });
    expect(fintech.json().meta.total).toBe(1);
    expect(fintech.json().data[0].founder.name).toBe('Priya Nair');

    const minScore = await harness.app.inject({ method: 'GET', url: '/api/discover?min_score=60' });
    expect(minScore.json().meta.total).toBe(1);

    const searched = await harness.app.inject({ method: 'GET', url: '/api/discover?search=PaySetu' });
    expect(searched.json().meta.total).toBe(1);

    const page2 = await harness.app.inject({ method: 'GET', url: '/api/discover?limit=1&page=2' });
    expect(page2.json().data).toHaveLength(1);
    expect(page2.json().meta.total).toBe(2);
    expect(page2.json().meta.total_pages).toBe(2);
  });

  it('returns founder detail with startup, sources and match explanation; 404 for unknown', async () => {
    const list = await harness.app.inject({ method: 'GET', url: '/api/discover?industry=Fintech' });
    priyaId = list.json().data[0].founder.id as string;

    const detail = await harness.app.inject({ method: 'GET', url: `/api/founders/${priyaId}` });
    expect(detail.statusCode).toBe(200);
    const data = detail.json().data;
    expect(data.startup.name).toBe('PaySetu');
    expect(data.sources.length).toBeGreaterThanOrEqual(2);
    expect(data.sources.some((s: { url: string }) => s.url.includes('paysetu'))).toBe(true);
    expect(data.match.overall_score).toBeGreaterThan(70);
    expect(data.match.score_breakdown.dimensions).toBeDefined();

    const missing = await harness.app.inject({ method: 'GET', url: '/api/founders/does-not-exist' });
    expect(missing.statusCode).toBe(404);
  });

  it('generates an evidence-grounded draft for a strong match', async () => {
    const list = await harness.app.inject({ method: 'GET', url: '/api/discover?industry=Fintech' });
    priyaId = list.json().data[0].founder.id as string;

    const res = await harness.app.inject({
      method: 'POST',
      url: '/api/drafts/generate',
      payload: { founder_id: priyaId, candidate_profile_id: candidateId },
    });
    expect(res.statusCode).toBe(201);
    const draft = res.json().data;
    expect(draft.status).toBe('generated');
    expect(draft.body).toContain('Priya');
    expect(draft.body).toContain('PaySetu');
    expect(draft.body).toContain('TypeScript');
    expect(draft.personalization_evidence.length).toBeGreaterThan(0);
    expect(
      draft.personalization_evidence.some(
        (e: { url?: string }) => typeof e.url === 'string' && e.url.includes('paysetu'),
      ),
    ).toBe(true);

    const fetched = await harness.app.inject({ method: 'GET', url: `/api/drafts/${draft.id}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().data.id).toBe(draft.id);
  });

  it('returns insufficient-evidence instead of inventing personalisation', async () => {
    const list = await harness.app.inject({ method: 'GET', url: '/api/discover?min_score=0' });
    const sparse = list.json().data.find((d: { founder: { name: string } }) => d.founder.name === 'Sparse Founder');
    expect(sparse).toBeDefined();

    const res = await harness.app.inject({
      method: 'POST',
      url: '/api/drafts/generate',
      payload: { founder_id: sparse.founder.id, candidate_profile_id: candidateId },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.error.code).toBe('INSUFFICIENT_EVIDENCE');
    expect(Array.isArray(body.error.details.gaps)).toBe(true);
    expect(body.error.details.gaps.length).toBeGreaterThan(0);
  });

  it('supports draft editing, approval, and rejects invalid transitions', async () => {
    const list = await harness.app.inject({ method: 'GET', url: '/api/discover?industry=Fintech' });
    priyaId = list.json().data[0].founder.id as string;
    const gen = await harness.app.inject({
      method: 'POST', url: '/api/drafts/generate',
      payload: { founder_id: priyaId, candidate_profile_id: candidateId },
    });
    const draftId = gen.json().data.id as string;

    const edited = await harness.app.inject({
      method: 'PATCH', url: `/api/drafts/${draftId}`, payload: { subject: 'A shorter, specific subject' },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().data.status).toBe('edited');
    expect(edited.json().data.subject).toBe('A shorter, specific subject');

    const approved = await harness.app.inject({
      method: 'PATCH', url: `/api/drafts/${draftId}`, payload: { status: 'approved' },
    });
    expect(approved.json().data.status).toBe('approved');

    const invalid = await harness.app.inject({
      method: 'PATCH', url: `/api/drafts/${draftId}`, payload: { status: 'test_sent' },
    });
    expect(invalid.statusCode).toBe(409);

    // Editing an approved draft reverts it to edited (needs re-approval).
    const reEdited = await harness.app.inject({
      method: 'PATCH', url: `/api/drafts/${draftId}`, payload: { body: 'Revised body with a specific stack mention.' },
    });
    expect(reEdited.json().data.status).toBe('edited');
  });
});
