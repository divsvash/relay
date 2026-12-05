import type { Transporter } from 'nodemailer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeApp, sampleImportData, strongProfile, type TestHarness } from './helpers.js';
import { SmtpTestMailer } from '../src/services/mailer.js';

async function setupApprovedDraft(harness: TestHarness): Promise<string> {
  const profile = await harness.app.inject({ method: 'PUT', url: '/api/profile', payload: strongProfile });
  const candidateId = profile.json().data.id as string;
  const founders = await harness.app.inject({ method: 'GET', url: '/api/founders?limit=100' });
  const priya = founders.json().data.find((d: { founder: { name: string } }) => d.founder.name === 'Priya Nair');
  const gen = await harness.app.inject({
    method: 'POST', url: '/api/drafts/generate',
    payload: { founder_id: priya.founder.id, candidate_profile_id: candidateId },
  });
  expect(gen.statusCode).toBe(201);
  const draftId = gen.json().data.id as string;
  const approved = await harness.app.inject({
    method: 'PATCH', url: `/api/drafts/${draftId}`, payload: { status: 'approved' },
  });
  expect(approved.statusCode).toBe(200);
  return draftId;
}

describe('test email restrictions', () => {
  let harness: TestHarness;
  afterEach(async () => {
    await harness?.cleanup();
  });

  it('rejects real-founder recipients with 403 even when SMTP is unconfigured', async () => {
    harness = await makeApp({
      seed: sampleImportData(),
      configOverrides: { testEmail: 'test@example.com' },
    });
    const draftId = await setupApprovedDraft(harness);

    const res = await harness.app.inject({
      method: 'POST',
      url: `/api/drafts/${draftId}/test-send`,
      payload: { recipient: 'priya@paysetu.example' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('TEST_RECIPIENT_ONLY');

    // Draft retained as approved (not test_sent).
    const draft = await harness.app.inject({ method: 'GET', url: `/api/drafts/${draftId}` });
    expect(draft.json().data.status).toBe('approved');
  });

  it('returns a clear configuration error and retains the draft when SMTP is missing', async () => {
    harness = await makeApp({
      seed: sampleImportData(),
      configOverrides: { testEmail: 'test@example.com' },
    });
    const draftId = await setupApprovedDraft(harness);

    const res = await harness.app.inject({
      method: 'POST',
      url: `/api/drafts/${draftId}/test-send`,
      payload: { recipient: 'test@example.com' },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('SMTP_NOT_CONFIGURED');

    const draft = await harness.app.inject({ method: 'GET', url: `/api/drafts/${draftId}` });
    expect(draft.json().data.status).toBe('approved');
  });

  it('sends only to TEST_EMAIL when SMTP is configured, and marks the draft test_sent', async () => {
    const sendMail = vi.fn(async () => ({ messageId: 'fake-1' }));
    const fakeTransporter = { sendMail } as unknown as Transporter;
    const smtp = { host: 'smtp.example.com', port: 587, from: 'relay@example.com' };
    const mailer = new SmtpTestMailer(smtp, 'test@example.com', fakeTransporter);

    harness = await makeApp({
      seed: sampleImportData(),
      configOverrides: { testEmail: 'test@example.com', smtp },
      mailer,
    });
    const draftId = await setupApprovedDraft(harness);

    const ok = await harness.app.inject({
      method: 'POST',
      url: `/api/drafts/${draftId}/test-send`,
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.status).toBe('test_sent');
    expect(ok.json().data.sent_to).toBe('test@example.com');
    expect(ok.json().data.test_only).toBe(true);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const sent = (sendMail.mock.calls[0] as unknown as [{ to: string; from: string }])[0];
    expect(sent.to).toBe('test@example.com');
    expect(sent.from).toBe('relay@example.com');

    // Even with SMTP configured, a founder address is refused server-side.
    const blocked = await harness.app.inject({
      method: 'POST',
      url: `/api/drafts/${draftId}/test-send`,
      payload: { recipient: 'founder@real-startup.example' },
    });
    expect(blocked.statusCode).toBe(403);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});
