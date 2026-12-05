import { describe, expect, it } from 'vitest';
import { parseResumeText } from '../src/services/resumeParser.js';

const RESUME = [
  'Priya Sharma',
  'Senior Software Engineer | priya@example.com',
  '',
  'Experience',
  'Senior Engineer at Acme with 5 years building TypeScript and Node.js services.',
  'Previously backend developer working with PostgreSQL and Redis.',
  '',
  'Education',
  'B.Tech in Computer Science, Example Institute of Technology, 2019',
  '',
  'Skills',
  'TypeScript, Node.js, React, PostgreSQL, System Design, Docker',
  '',
  'Interests',
  'Open source, mentoring',
].join('\n');

describe('parseResumeText', () => {
  it('extracts name, email, role, education, experience and technologies', () => {
    const result = parseResumeText(RESUME);
    expect(result.name).toBe('Priya Sharma');
    expect(result.email).toBe('priya@example.com');
    expect(result.current_role).toContain('Senior Software Engineer');
    expect(result.education).toContain('B.Tech');
    // No professional-summary section: employment is structured, and the
    // legacy summary field stays empty rather than swallowing job history.
    expect(result.professional_summary).toBeNull();
    expect(result.experience_summary).toBeNull();
    expect(result.employment_history).toHaveLength(1);
    expect(result.employment_history[0]?.role).toBe('Senior Engineer');
    expect(result.employment_history[0]?.description).toContain('PostgreSQL');
    expect(result.technologies).toContain('TypeScript');
    expect(result.technologies).toContain('Node.js');
    expect(result.technologies).toContain('PostgreSQL');
    expect(result.technologies).toContain('Docker');
    expect(result.skills).toContain('System Design');
    expect(result.extraction_status.email).toBe('extracted');
  });

  it('reports not_found instead of inventing data for empty text', () => {
    const result = parseResumeText('   \n   ');
    expect(result.name).toBeNull();
    expect(result.email).toBeNull();
    expect(result.skills).toEqual([]);
    expect(result.extraction_status.name).toBe('not_found');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('does not claim certainty for heuristic name detection', () => {
    const result = parseResumeText(RESUME);
    expect(result.confidence.name).toBe('medium');
    expect(result.warnings.some((w) => w.includes('heuristically'))).toBe(true);
  });
});
