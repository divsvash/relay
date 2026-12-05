import { describe, expect, it } from 'vitest';
import type { CandidateProfile, Founder, Startup } from '../src/db/schema.js';
import { computeMatch, DEFAULT_WEIGHTS } from '../src/services/matching.js';

const baseCandidate: CandidateProfile = {
  id: 'cand-1',
  name: 'Aarav Sharma',
  email: 'aarav@example.com',
  current_role: 'Senior Software Engineer',
  education: 'B.Tech, Example Institute',
  experience_summary: 'Senior software engineer with 6 years of experience building TypeScript services.',
  skills: ['System Design'],
  technologies: ['TypeScript', 'Node.js', 'React', 'PostgreSQL'],
  interests: [],
  preferred_company_stages: ['seed'],
  preferred_industries: ['Fintech'],
  preferred_locations: ['Bangalore'],
  resume_text: '',
  resume_filename: null,
  location: null,
  professional_summary: '',
  employment_history: [],
  projects: [],
  education_details: [],
  certifications: [],
  achievements: [],
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2024-01-01T00:00:00.000Z',
};

const baseFounder: Founder = {
  id: 'founder-1',
  name: 'Priya Nair',
  designation: 'Co-founder & CTO',
  bio: 'Payments background.',
  linkedin_url: 'https://www.linkedin.com/in/priya-nair-sample',
  email: null,
  email_status: 'unknown',
  location: 'Bangalore',
  experience: '8 years in payments.',
  education: 'B.Tech',
  skills: ['TypeScript', 'Node.js'],
  primary_startup_id: 'startup-1',
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2024-01-01T00:00:00.000Z',
};

const baseStartup: Startup = {
  id: 'startup-1',
  name: 'PaySetu',
  slug: 'paysetu',
  website: 'https://paysetu.example',
  domain: 'paysetu.example',
  description: 'Payment reconciliation APIs.',
  industry: 'Fintech',
  stage: 'seed',
  headquarters: 'Bangalore',
  locations: ['Bangalore'],
  technologies: ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis'],
  hiring_signals: [],
  size: '11-50',
  founded_year: 2023,
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2024-01-01T00:00:00.000Z',
};

describe('matching engine', () => {
  it('scores a strong overlap highly with full coverage and explainable reasons', () => {
    const result = computeMatch(baseCandidate, baseFounder, baseStartup);
    expect(result.coverage_percent).toBe(100);
    expect(result.overall_score).toBeGreaterThan(75);
    expect(result.overall_score).toBeLessThanOrEqual(100);
    expect(result.match_reasons.length).toBeGreaterThan(0);
    expect(result.missing_dimensions).toEqual([]);
    expect(result.evidence_references.length).toBeGreaterThan(0);
    const tech = result.score_breakdown.dimensions.technical_skill_overlap;
    expect(tech.available).toBe(true);
    expect(tech.matched).toContain('typescript');
    expect(tech.matched).toContain('postgresql');
  });

  it('is deterministic', () => {
    const a = computeMatch(baseCandidate, baseFounder, baseStartup);
    const b = computeMatch(baseCandidate, baseFounder, baseStartup);
    expect(a).toEqual(b);
  });

  it('does not award points for missing data and exposes low coverage', () => {
    const sparseCandidate: CandidateProfile = {
      ...baseCandidate,
      current_role: '',
      experience_summary: '',
      skills: [],
      technologies: [],
      interests: [],
      preferred_company_stages: [],
      preferred_industries: [],
      preferred_locations: [],
    };
    const result = computeMatch(sparseCandidate, baseFounder, baseStartup);
    expect(result.overall_score).toBe(0);
    expect(result.coverage_percent).toBe(0);
    expect(result.score_breakdown.dimensions.technical_skill_overlap.score).toBeNull();
    expect(result.score_breakdown.dimensions.technical_skill_overlap.available).toBe(false);
    expect(result.missing_dimensions.length).toBe(5);
  });

  it('renormalizes over available dimensions only', () => {
    // Founder/startup with no technical or industry evidence, but location present.
    const founderNoSkills: Founder = { ...baseFounder, skills: [], bio: null, experience: null };
    const startupSparse: Startup = {
      ...baseStartup, industry: null, technologies: [], stage: null, locations: [], headquarters: null,
    };
    const founderNoLoc: Founder = { ...founderNoSkills, location: null };
    const result = computeMatch(baseCandidate, founderNoLoc, startupSparse);
    // Experience-vs-stage also missing (no stage) => nothing available.
    expect(result.coverage_percent).toBe(0);
    expect(result.overall_score).toBe(0);
  });

  it('scores a genuine industry mismatch as an available zero, not as missing', () => {
    const result = computeMatch(
      { ...baseCandidate, preferred_industries: ['HealthTech'] },
      baseFounder,
      baseStartup,
    );
    const industry = result.score_breakdown.dimensions.industry_domain_relevance;
    expect(industry.available).toBe(true);
    expect(industry.score).toBe(0);
    expect(result.weak_dimensions).toContain('industry_domain_relevance');
  });

  it('normalizes aliases (node vs Node.js)', () => {
    const founder: Founder = { ...baseFounder, skills: ['node'] };
    const startup: Startup = { ...baseStartup, technologies: ['TS'] };
    const result = computeMatch(baseCandidate, founder, startup);
    expect(result.score_breakdown.dimensions.technical_skill_overlap.matched).toContain('node.js');
    expect(result.score_breakdown.dimensions.technical_skill_overlap.matched).toContain('typescript');
  });

  it('categorises free-text research stages like "Series D (Aug 2021, per Wikipedia)" as late-stage', () => {
    const junior: CandidateProfile = {
      ...baseCandidate,
      current_role: 'Junior Developer',
      experience_summary: 'Junior developer with 1 year of experience.',
      professional_summary: '',
      employment_history: [],
    };
    const result = computeMatch(junior, baseFounder, {
      ...baseStartup,
      stage: 'Series D (Aug 2021, per Wikipedia)',
    });
    // Late-stage × junior = 45 (growth-stage would be 55).
    expect(result.score_breakdown.dimensions.experience_stage_fit.score).toBe(45);
  });

  it('matches preferred stage "series-a" against free-text "Series A (2020)"', () => {
    const candidate: CandidateProfile = {
      ...baseCandidate,
      preferred_company_stages: ['series-a'],
      preferred_locations: [],
    };
    const result = computeMatch(candidate, baseFounder, {
      ...baseStartup,
      stage: 'Series A (2020, per Wikipedia)',
    });
    expect(result.score_breakdown.dimensions.location_preferences.matched).toContain('stage preference');
  });

  it('respects configurable weights', () => {
    const a = computeMatch(baseCandidate, baseFounder, baseStartup);
    const b = computeMatch(baseCandidate, baseFounder, baseStartup, {
      weights: { ...DEFAULT_WEIGHTS, technical_skill_overlap: 60, industry_domain_relevance: 0 },
    });
    expect(b.overall_score).not.toBe(a.overall_score);
    expect(b.score_breakdown.weights.technical_skill_overlap).toBe(60);
  });
});
