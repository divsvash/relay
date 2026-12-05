import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeApp, sampleImportData, strongProfile, type TestHarness } from './helpers.js';

describe('outreach CRM + meetings + dashboard', () => {
  let harness: TestHarness;
  let candidateId: string;
  let priyaId: string;

  async function founderIdByName(name: string): Promise<string> {
    const res = await harness.app.inject({ method: 'GET', url: '/api/founders?limit=100' });
    const row = res.json().data.find((d: { founder: { name: string } }) => d.founder.name === name);
    return row.founder.id as string;
  }

  beforeEach(async () => {
    harness = await makeApp({ seed: sampleImportData() });
    const profile = await harness.app.inject({ method: 'PUT', url: '/api/profile', payload: strongProfile });
    candidateId = profile.json().data.id as string;
    priyaId = await founderIdByName('Priya Nair');
  });
  afterEach(async () => {
    await harness.cleanup();
  });

  it('walks contacted → replied → meeting_set → completed and rejects jumps/backwards', async () => {
    const created = await harness.app.inject({
      method: 'POST', url: '/api/outreach', payload: { founder_id: priyaId, notes: 'Initial touchpoint (recorded manually).' },
    });
    expect(created.statusCode).toBe(201);
    const outreachId = created.json().data.id as string;
    expect(created.json().data.status).toBe('contacted');
    expect(created.json().data.activity_history).toHaveLength(1);

    const jump = await harness.app.inject({
      method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'meeting_set' },
    });
    expect(jump.statusCode).toBe(409);
    expect(jump.json().error.code).toBe('CONFLICT');

    const replied = await harness.app.inject({
      method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'replied', notes: 'Founder replied positively.' },
    });
    expect(replied.statusCode).toBe(200);
    expect(replied.json().data.status).toBe('replied');

    const backwards = await harness.app.inject({
      method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'contacted' },
    });
    expect(backwards.statusCode).toBe(409);

    const meetingSet = await harness.app.inject({
      method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'meeting_set' },
    });
    expect(meetingSet.json().data.status).toBe('meeting_set');

    const completed = await harness.app.inject({
      method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'completed' },
    });
    expect(completed.json().data.status).toBe('completed');
    expect(completed.json().data.activity_history.length).toBeGreaterThanOrEqual(4);

    const afterCompleted = await harness.app.inject({
      method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'replied' },
    });
    expect(afterCompleted.statusCode).toBe(409);
  });

  it('prevents duplicate active outreach for the same founder', async () => {
    const first = await harness.app.inject({ method: 'POST', url: '/api/outreach', payload: { founder_id: priyaId } });
    expect(first.statusCode).toBe(201);
    const dupe = await harness.app.inject({ method: 'POST', url: '/api/outreach', payload: { founder_id: priyaId } });
    expect(dupe.statusCode).toBe(409);
    expect(dupe.json().error.details.existing_outreach_id).toBe(first.json().data.id);

    // After completion a fresh record is allowed.
    const id = first.json().data.id as string;
    for (const status of ['replied', 'meeting_set', 'completed'] as const) {
      const res = await harness.app.inject({ method: 'PATCH', url: `/api/outreach/${id}`, payload: { status } });
      expect(res.statusCode).toBe(200);
    }
    const fresh = await harness.app.inject({ method: 'POST', url: '/api/outreach', payload: { founder_id: priyaId } });
    expect(fresh.statusCode).toBe(201);
  });

  it('schedules meetings, auto-advances replied outreach, and rejects meetings for completed outreach', async () => {
    const created = await harness.app.inject({ method: 'POST', url: '/api/outreach', payload: { founder_id: priyaId } });
    const outreachId = created.json().data.id as string;
    await harness.app.inject({ method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'replied' } });

    const future = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const meeting = await harness.app.inject({
      method: 'POST',
      url: '/api/meetings',
      payload: { outreach_id: outreachId, title: 'Intro call', scheduled_at: future, meeting_url: 'https://meet.example.com/intro' },
    });
    expect(meeting.statusCode).toBe(201);
    expect(meeting.json().data.founder_id).toBe(priyaId);
    expect(meeting.json().data.scheduled_at).toBe(future);

    const outreachNow = await harness.app.inject({ method: 'GET', url: `/api/outreach/${outreachId}` });
    expect(outreachNow.json().data.status).toBe('meeting_set');

    const upcoming = await harness.app.inject({ method: 'GET', url: '/api/meetings?upcoming=true' });
    expect(upcoming.json().data).toHaveLength(1);

    const patched = await harness.app.inject({
      method: 'PATCH', url: `/api/meetings/${meeting.json().data.id}`, payload: { title: 'Intro call (rescheduled)' },
    });
    expect(patched.json().data.title).toContain('rescheduled');

    await harness.app.inject({ method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'completed' } });
    const blocked = await harness.app.inject({
      method: 'POST', url: '/api/meetings',
      payload: { outreach_id: outreachId, title: 'Too late', scheduled_at: future },
    });
    expect(blocked.statusCode).toBe(409);
  });

  it('aggregates the dashboard from persisted records', async () => {
    // Generate a draft + outreach + meeting so every counter is exercised.
    const gen = await harness.app.inject({
      method: 'POST', url: '/api/drafts/generate',
      payload: { founder_id: priyaId, candidate_profile_id: candidateId },
    });
    expect(gen.statusCode).toBe(201);

    const outreachRes = await harness.app.inject({
      method: 'POST', url: '/api/outreach',
      payload: { founder_id: priyaId, draft_id: gen.json().data.id },
    });
    const outreachId = outreachRes.json().data.id as string;
    await harness.app.inject({ method: 'PATCH', url: `/api/outreach/${outreachId}`, payload: { status: 'replied' } });
    const future = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    await harness.app.inject({
      method: 'POST', url: '/api/meetings',
      payload: { outreach_id: outreachId, title: 'Dashboard meeting', scheduled_at: future },
    });

    const dash = await harness.app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(dash.statusCode).toBe(200);
    const data = dash.json().data;
    expect(data.total_founders_discovered).toBe(2);
    expect(data.total_startups).toBe(2);
    expect(data.matches_available).toBeGreaterThanOrEqual(1);
    expect(data.drafts_generated).toBe(1);
    expect(data.drafts_awaiting_review).toBe(1);
    expect(data.outreach_by_status.meeting_set).toBe(1);
    expect(data.upcoming_meetings_count).toBe(1);
    expect(data.upcoming_meetings).toHaveLength(1);
    expect(Array.isArray(data.recent_activity)).toBe(true);
    expect(data.recent_activity.length).toBeGreaterThan(0);
  });
});
