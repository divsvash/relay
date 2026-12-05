import { afterEach, describe, expect, it } from 'vitest';
import { parseResumeText } from '../src/services/resumeParser.js';
import { computeMatch } from '../src/services/matching.js';
import type { CandidateProfile } from '../src/db/schema.js';
import { makeApp, makePdf, multipartBody, type TestHarness } from './helpers.js';

const REALISTIC_RESUME = [
  'Asha Verma',
  'Senior Backend Engineer | asha@example.com | Bangalore',
  '',
  'Professional Summary',
  'Backend engineer with 6 years of experience building payment',
  'infrastructure and ledger systems in TypeScript and Node.js.',
  '',
  'Experience',
  'Senior Backend Engineer — ZetaPay | Jan 2022 – Present',
  'Led payment APIs in TypeScript serving NBFC clients.',
  'Built a reconciliation engine processing two million rows daily.',
  '',
  'Backend Developer, CoreStack Solutions (2019 – 2022)',
  'Built Node.js services and PostgreSQL-backed internal tools.',
  '',
  'Projects',
  'LedgerSync: Double-entry ledger library for fintech apps',
  'Downloaded 40k times; built with TypeScript and PostgreSQL.',
  '',
  'ResumeFixer — CLI tool that parses resumes into structured JSON',
  'Written in Python with a FastAPI service.',
  '',
  'Education',
  'B.Tech in Computer Science, Example Institute of Technology, 2016-2020, CGPA: 8.7',
  'M.Tech, Example University, 2020-2022, CGPA: 9.1',
  '',
  'Skills',
  'TypeScript, node, NODEJS, Node.js, PostgreSQL, postgres, System Design,',
  'Docker, AWS Certified Developer, Smart India Hackathon Winner',
  '',
  'Certifications',
  'AWS Solutions Architect (2023)',
  '',
  'Achievements',
  'Google Code Jam Finalist 2021',
].join('\n');

describe('semantic resume extraction', () => {
  it('separates professional summary from employment history', () => {
    const result = parseResumeText(REALISTIC_RESUME);
    expect(result.professional_summary).toContain('Backend engineer with 6 years');
    expect(result.experience_summary).toBe(result.professional_summary);
    expect(result.employment_history).toHaveLength(2);
    expect(result.employment_history[0]?.role).toBe('Senior Backend Engineer');
    expect(result.employment_history[0]?.organization).toContain('ZetaPay');
    expect(result.employment_history[0]?.dates).toContain('2022');
    expect(result.employment_history[0]?.description).toContain('reconciliation engine');
    expect(result.employment_history[0]?.description).not.toContain('Backend engineer with 6 years');
    expect(result.employment_history[1]?.role).toBe('Backend Developer');
    expect(result.employment_history[1]?.organization).toContain('CoreStack');
    expect(result.fields.professional_summary?.source_section).toBe('summary');
    expect(result.fields.employment_history?.source_section).toBe('experience');
  });

  it('extracts multiple projects with their technologies', () => {
    const result = parseResumeText(REALISTIC_RESUME);
    expect(result.projects).toHaveLength(2);
    expect(result.projects[0]?.name).toBe('LedgerSync');
    expect(result.projects[0]?.technologies).toContain('TypeScript');
    expect(result.projects[1]?.name).toBe('ResumeFixer');
    expect(result.projects[1]?.technologies).toContain('Python');
  });

  it('structures education with institution, degree, dates and CGPA', () => {
    const result = parseResumeText(REALISTIC_RESUME);
    expect(result.education_details).toHaveLength(2);
    const [btech, mtech] = result.education_details;
    expect(btech?.degree).toContain('B.Tech');
    expect(btech?.specialization).toBe('Computer Science');
    expect(btech?.institution).toContain('Example Institute of Technology');
    expect(btech?.cgpa).toContain('8.7');
    expect(mtech?.degree).toContain('M.Tech');
    expect(mtech?.cgpa).toContain('9.1');
    // Legacy synthesized text still carries the facts for old consumers.
    expect(result.education).toContain('B.Tech');
    expect(result.education).toContain('CGPA: 8.7');
    // Two different CGPAs are surfaced as a conflict, not silently merged.
    expect(result.conflicts.some((c) => c.field === 'education')).toBe(true);
  });

  it('keeps certifications and achievements out of skills, and normalizes technologies', () => {
    const result = parseResumeText(REALISTIC_RESUME);
    expect(result.skills).toContain('System Design');
    expect(result.skills.map((s) => s.toLowerCase())).not.toContain('nodejs');
    expect(result.skills.join(' ')).not.toContain('AWS Certified');
    expect(result.skills.join(' ')).not.toContain('Hackathon');
    expect(result.certifications.join(' ')).toContain('AWS Certified Developer');
    expect(result.certifications.join(' ')).toContain('AWS Solutions Architect');
    expect(result.achievements.join(' ')).toContain('Smart India Hackathon Winner');
    expect(result.achievements.join(' ')).toContain('Google Code Jam Finalist');

    const nodeOccurrences = result.technologies.filter((t) => t === 'Node.js');
    expect(nodeOccurrences).toHaveLength(1);
    expect(result.technologies.filter((t) => t === 'PostgreSQL')).toHaveLength(1);
    expect(result.technologies).toContain('Docker');
    expect(result.technologies).toContain('FastAPI');
  });

  it('leaves interests empty when none are stated and never infers them', () => {
    const result = parseResumeText(REALISTIC_RESUME);
    expect(result.interests).toEqual([]);
    expect(result.extraction_status.interests).toBe('not_found');
    expect(result.fields.interests?.requires_confirmation).toBe(false);
  });

  it('extracts identity location from the header', () => {
    const result = parseResumeText(REALISTIC_RESUME);
    expect(result.location).toContain('Bangalore');
    expect(result.fields.location?.status).toBe('extracted');
  });

  it('surfaces conflicting emails and roles for human confirmation', () => {
    const text = [
      'Ravi Kumar',
      'Staff Engineer | ravi.old@example.com',
      'Contact: ravi.new@example.com',
      '',
      'Experience',
      'Backend Engineer — Acme | 2021 – Present',
      'Built APIs.',
    ].join('\n');
    const result = parseResumeText(text);
    const fields = result.conflicts.map((c) => c.field);
    expect(fields).toContain('email');
    expect(fields).toContain('current_role');
    expect(result.fields.email?.requires_confirmation).toBe(true);
    expect(result.fields.current_role?.requires_confirmation).toBe(true);
    // First email is suggested, not silently authoritative.
    expect(result.email).toBe('ravi.old@example.com');
  });

  it('handles empty sections without inventing information', () => {
    const text = [
      'Sam Lee',
      'sam@example.com',
      '',
      'Experience',
      'Education',
      'Skills',
      'Interests',
      'Reading',
    ].join('\n');
    const result = parseResumeText(text);
    expect(result.employment_history).toEqual([]);
    expect(result.education_details).toEqual([]);
    expect(result.skills).toEqual([]);
    expect(result.interests).toEqual(['Reading']);
    expect(result.extraction_status.employment_history).toBe('not_found');
    expect(result.extraction_status.education).toBe('not_found');
  });

  it('attaches provenance to every extracted field', () => {
    const result = parseResumeText(REALISTIC_RESUME);
    for (const field of ['name', 'email', 'professional_summary', 'employment_history', 'education', 'skills', 'technologies']) {
      const meta = result.fields[field];
      expect(meta, field).toBeDefined();
      expect(meta?.status).toBe('extracted');
      expect(meta?.evidence, field).toBeTruthy();
      expect(typeof meta?.requires_confirmation).toBe('boolean');
    }
    expect(result.fields.skills?.source_section).toBe('skills');
    expect(result.fields.education?.source_section).toBe('education');
  });
});

describe('matching uses the structured profile', () => {
  it('reads seniority from employment history and technologies from projects', () => {
    const candidate = {
      id: 'cand-x',
      name: 'Asha Verma',
      email: 'asha@example.com',
      current_role: '',
      education: '',
      experience_summary: '',
      location: 'Bangalore',
      professional_summary: '',
      employment_history: [
        { role: 'Senior Backend Engineer', organization: 'ZetaPay', dates: 'Jan 2022 – Present', description: 'Led payment APIs for 6 years.' },
      ],
      projects: [{ name: 'LedgerSync', description: 'Ledger library', technologies: ['TypeScript', 'PostgreSQL'] }],
      education_details: [],
      certifications: [],
      achievements: [],
      skills: [],
      technologies: [],
      interests: [],
      preferred_company_stages: ['seed'],
      preferred_industries: ['Fintech'],
      preferred_locations: ['Bangalore'],
      resume_text: '',
      resume_filename: null,
      created_at: '2024-01-01T00:00:00.000Z',
      updated_at: '2024-01-01T00:00:00.000Z',
    } satisfies CandidateProfile;

    const founder = {
      id: 'f1', name: 'Priya', designation: null, bio: null, linkedin_url: null, email: null,
      email_status: 'unknown' as const, location: 'Bangalore', experience: null, education: null,
      skills: ['TypeScript', 'PostgreSQL'], primary_startup_id: 's1',
      created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
    };
    const startup = {
      id: 's1', name: 'PaySetu', slug: 'paysetu', website: null, domain: 'paysetu.example',
      description: null, industry: 'Fintech', stage: 'seed', headquarters: 'Bangalore',
      locations: ['Bangalore'], technologies: ['TypeScript', 'PostgreSQL'], hiring_signals: [],
      size: null, founded_year: null,
      created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
    };

    const result = computeMatch(candidate, founder, startup);
    // Senior-level detection comes from employment_history, not the summary.
    expect(result.score_breakdown.dimensions.experience_stage_fit.available).toBe(true);
    // Project technologies count toward technical overlap.
    expect(result.score_breakdown.dimensions.technical_skill_overlap.matched).toContain('typescript');
    expect(result.score_breakdown.dimensions.technical_skill_overlap.matched).toContain('postgresql');
  });
});

describe('profile API persists structured resume fields', () => {
  let harness: TestHarness;
  afterEach(async () => {
    await harness?.cleanup();
  });

  it('round-trips employment, projects, education, certifications via PUT', async () => {
    harness = await makeApp();
    const res = await harness.app.inject({
      method: 'PUT',
      url: '/api/profile',
      payload: {
        name: 'Asha Verma',
        professional_summary: 'Backend engineer with 6 years of experience.',
        location: 'Bangalore',
        employment_history: [
          { role: 'Senior Backend Engineer', organization: 'ZetaPay', dates: 'Jan 2022 – Present', description: 'Led payment APIs.' },
        ],
        projects: [{ name: 'LedgerSync', description: 'Ledger library', technologies: ['TypeScript'] }],
        education_details: [
          { institution: 'Example Institute', degree: 'B.Tech', specialization: 'Computer Science', dates: '2016-2020', cgpa: 'CGPA: 8.7' },
        ],
        certifications: ['AWS Solutions Architect'],
        achievements: ['Hackathon Winner 2022'],
      },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.professional_summary).toContain('Backend engineer');
    expect(data.location).toBe('Bangalore');
    expect(data.employment_history).toHaveLength(1);
    expect(data.employment_history[0].organization).toBe('ZetaPay');
    expect(data.projects[0].technologies).toEqual(['TypeScript']);
    expect(data.education_details[0].cgpa).toContain('8.7');
    expect(data.certifications).toEqual(['AWS Solutions Architect']);
    expect(data.achievements).toEqual(['Hackathon Winner 2022']);
  });

  it('persists structured extraction from a PDF upload', async () => {
    harness = await makeApp();
    const pdf = await makePdf(REALISTIC_RESUME.split('\n'));
    const { payload, contentType } = multipartBody('file', 'asha-verma.pdf', pdf);
    const res = await harness.app.inject({
      method: 'POST',
      url: '/api/profile/resume',
      headers: { 'content-type': contentType },
      payload,
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.data.extraction.employment_history.length).toBeGreaterThanOrEqual(2);
    expect(body.data.extraction.education_details.length).toBeGreaterThanOrEqual(1);
    expect(body.data.extraction.certifications.length).toBeGreaterThanOrEqual(1);
    expect(body.data.profile.employment_history.length).toBeGreaterThanOrEqual(2);
    expect(body.data.profile.professional_summary).toContain('Backend engineer');
    expect(body.data.profile.interests).toEqual([]);
  });
});
