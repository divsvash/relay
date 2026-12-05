import { afterEach, describe, expect, it } from 'vitest';
import { makeApp, makePdf, multipartBody, strongProfile, type TestHarness } from './helpers.js';

describe('profile CRUD', () => {
  let harness: TestHarness;
  afterEach(async () => {
    await harness?.cleanup();
  });

  it('returns 404 before a profile exists, then creates and updates via PUT', async () => {
    harness = await makeApp();
    const missing = await harness.app.inject({ method: 'GET', url: '/api/profile' });
    expect(missing.statusCode).toBe(404);

    const created = await harness.app.inject({ method: 'PUT', url: '/api/profile', payload: strongProfile });
    expect(created.statusCode).toBe(200);
    const createdBody = created.json();
    expect(createdBody.success).toBe(true);
    expect(createdBody.data.name).toBe('Aarav Sharma');
    expect(createdBody.data.skills).toEqual(['System Design', 'API Design']);
    const profileId = createdBody.data.id as string;

    const fetched = await harness.app.inject({ method: 'GET', url: '/api/profile' });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().data.id).toBe(profileId);

    const updated = await harness.app.inject({
      method: 'PUT',
      url: '/api/profile',
      payload: { current_role: 'Staff Engineer', preferred_locations: ['Pune'] },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.current_role).toBe('Staff Engineer');
    expect(updated.json().data.name).toBe('Aarav Sharma'); // untouched fields preserved

    const refetched = await harness.app.inject({ method: 'GET', url: '/api/profile' });
    expect(refetched.json().data.current_role).toBe('Staff Engineer');
    expect(refetched.json().data.preferred_locations).toEqual(['Pune']);
  });

  it('rejects invalid emails and wrong-typed fields with 400', async () => {
    harness = await makeApp();
    const badEmail = await harness.app.inject({
      method: 'PUT', url: '/api/profile', payload: { email: 'not-an-email' },
    });
    expect(badEmail.statusCode).toBe(400);
    expect(badEmail.json().error.code).toBe('VALIDATION_ERROR');

    const badSkills = await harness.app.inject({
      method: 'PUT', url: '/api/profile', payload: { skills: 'TypeScript' },
    });
    expect(badSkills.statusCode).toBe(400);
  });
});

describe('resume ingestion', () => {
  let harness: TestHarness;
  afterEach(async () => {
    await harness?.cleanup();
  });

  const resumeLines = [
    'Aarav Sharma',
    'Senior Software Engineer',
    'aarav@example.com',
    'Education',
    'B.Tech, Example Institute of Technology',
    'Skills',
    'TypeScript, Node.js, React, PostgreSQL, System Design',
    'Experience',
    'Senior engineer with 6 years building APIs with Node.js and TypeScript.',
  ];

  it('extracts structured suggestions from a PDF and preserves resume text', async () => {
    harness = await makeApp();
    const pdf = await makePdf(resumeLines);
    const { payload, contentType } = multipartBody('file', 'aarav-resume.pdf', pdf);
    const res = await harness.app.inject({
      method: 'POST',
      url: '/api/profile/resume',
      headers: { 'content-type': contentType },
      payload,
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.data.extraction.name).toBe('Aarav Sharma');
    expect(body.data.extraction.email).toBe('aarav@example.com');
    expect(body.data.extraction.technologies).toContain('TypeScript');
    expect(body.data.extraction.technologies).toContain('PostgreSQL');
    expect(body.data.extraction.extraction_status.email).toBe('extracted');
    expect(body.data.profile.resume_filename).toBe('aarav-resume.pdf');
    expect(body.data.profile.resume_text).toContain('Aarav Sharma');

    const profile = await harness.app.inject({ method: 'GET', url: '/api/profile' });
    expect(profile.json().data.name).toBe('Aarav Sharma');
    expect(profile.json().data.current_role).toContain('Software Engineer');
  });

  it('does not overwrite user-edited fields on a subsequent upload', async () => {
    harness = await makeApp();
    await harness.app.inject({ method: 'PUT', url: '/api/profile', payload: { name: 'Custom Name', skills: ['Go'] } });

    const pdf = await makePdf(resumeLines);
    const { payload, contentType } = multipartBody('file', 'resume.pdf', pdf);
    const res = await harness.app.inject({
      method: 'POST', url: '/api/profile/resume',
      headers: { 'content-type': contentType }, payload,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.profile.name).toBe('Custom Name');
    expect(res.json().data.profile.skills).toEqual(['Go']);
    expect(res.json().data.profile.resume_text).toContain('Senior Software Engineer');
  });

  it('rejects non-PDF uploads and missing files', async () => {
    harness = await makeApp();
    const { payload, contentType } = multipartBody('file', 'notes.txt', Buffer.from('hello world not a pdf'));
    const res = await harness.app.inject({
      method: 'POST', url: '/api/profile/resume',
      headers: { 'content-type': contentType }, payload,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('UNSUPPORTED_FILE_TYPE');

    const noFile = await harness.app.inject({ method: 'POST', url: '/api/profile/resume', payload: {} });
    expect(noFile.statusCode).toBe(400);
  });
});
