import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openMigratedDb, type CreatedDb } from '../src/db/client.js';
import { founderSources, founders, sources, startupSources, startups } from '../src/db/schema.js';
import { formatTextValue, importData } from '../src/services/importer.js';

/**
 * Realistic Instinct-shaped fixture: founders nested inside startups,
 * null emails/LinkedIn URLs (email_status unknown), array-valued
 * experience/education (including object entries), explicit null optional
 * fields, and omitted optional fields.
 */
function nestedFixture() {
  return {
    startups: [
      {
        name: 'AlphaTech',
        domain: 'alphatech.example',
        website: 'https://alphatech.example',
        description: 'AlphaTech builds workflow automation for Indian NBFCs.',
        industry: 'SaaS',
        stage: 'seed',
        headquarters: null,
        locations: ['Bangalore'],
        technologies: ['TypeScript', 'Node.js'],
        hiring_signals: null,
        size: null,
        founded_year: 2021,
        sources: [
          {
            url: 'https://example.com/alphatech/profile',
            title: 'AlphaTech profile',
            publisher: 'Research directory',
            source_type: 'company_profile',
          },
          'https://example.com/alphatech/blog',
        ],
        founders: [
          {
            name: 'Asha Rao',
            designation: 'Co-founder & CTO',
            bio: null,
            linkedin_url: null,
            email: null,
            email_status: 'unknown',
            location: 'Bangalore',
            experience: [
              { role: 'Backend Engineer', company: 'ExampleFin', summary: 'Built payment APIs' },
              'CTO at AlphaTech since 2021',
            ],
            education: ['B.Tech, Example Institute (2016)', 'M.S. Computer Science, Example University (2019)'],
            skills: ['TypeScript', 'Node.js', 'System Design'],
            sources: [{ url: 'https://example.com/asha-rao/profile', title: 'Asha Rao profile' }],
          },
          {
            // Optional fields largely omitted or explicitly null.
            name: 'Kabir Shah',
            email: null,
            linkedin_url: null,
            email_status: null,
            experience: 'Software engineer working on internal tools.',
            education: null,
            skills: null,
            sources: [],
          },
        ],
      },
      {
        name: 'BetaWorks',
        domain: null,
        website: 'https://www.betaworks.example/',
        description: null,
        industry: 'HealthTech',
        stage: null,
        headquarters: ['Hyderabad', 'Remote'],
        locations: null,
        technologies: null,
        founded_year: '2019',
        sources: [{ href: 'https://example.com/betaworks/profile', name: 'BetaWorks profile' }],
        founders: [
          {
            name: 'Meera Iyer',
            designation: 'Founder & CEO',
            bio: 'Clinician-founder.',
            linkedin_url: null,
            email: null,
            email_status: 'unknown',
            location: null,
            experience: 'Doctor and healthtech operator for a decade.',
            education: [{ degree: 'MBBS', institution: 'Example Medical College', year: 2015 }],
            skills: ['Python'],
            source_url: 'https://example.com/meera-iyer/profile',
          },
        ],
      },
    ],
  };
}

describe('nested (Instinct-shaped) import', () => {
  let dir: string;
  let created: CreatedDb;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'relay-nested-'));
    created = openMigratedDb(join(dir, 'test.sqlite'));
  });
  afterEach(() => {
    created.sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('imports nested founders, nulls, array experience/education and all source shapes', () => {
    const report = importData(created.db, nestedFixture());

    expect(report.startups).toEqual({ inserted: 2, updated: 0, skipped: 0, failed: 0 });
    expect(report.founders).toEqual({ inserted: 3, updated: 0, skipped: 0, failed: 0 });
    expect(report.sources).toEqual({ inserted: 5, updated: 0, skipped: 0, failed: 0 });
    expect(report.unresolved_startup_references).toEqual([]);
    expect(report.errors).toEqual([]);

    const startupRows = created.db.select().from(startups).all();
    expect(startupRows).toHaveLength(2);
    const alpha = startupRows.find((s) => s.domain === 'alphatech.example') as (typeof startupRows)[0];
    const beta = startupRows.find((s) => s.name === 'BetaWorks') as (typeof startupRows)[0];
    // Null optional startup fields stored as null / empty lists.
    expect(alpha.headquarters).toBeNull();
    expect(alpha.hiring_signals).toEqual([]);
    expect(alpha.size).toBeNull();
    // Domain derived from website; array headquarters joined; string year coerced.
    expect(beta.domain).toBe('betaworks.example');
    expect(beta.headquarters).toBe('Hyderabad, Remote');
    expect(beta.founded_year).toBe(2019);
    expect(beta.locations).toEqual([]);

    const founderRows = created.db.select().from(founders).all();
    expect(founderRows).toHaveLength(3);
    const asha = founderRows.find((f) => f.name === 'Asha Rao') as (typeof founderRows)[0];
    const kabir = founderRows.find((f) => f.name === 'Kabir Shah') as (typeof founderRows)[0];
    const meera = founderRows.find((f) => f.name === 'Meera Iyer') as (typeof founderRows)[0];

    // Association to the correct startup (Asha/Kabir → AlphaTech, Meera → BetaWorks).
    expect(asha.primary_startup_id).toBe(alpha.id);
    expect(kabir.primary_startup_id).toBe(alpha.id);
    expect(meera.primary_startup_id).toBe(beta.id);

    // Null email/LinkedIn stay null; status stays unknown — never inferred.
    for (const founder of [asha, kabir, meera]) {
      expect(founder.email).toBeNull();
      expect(founder.linkedin_url).toBeNull();
      expect(founder.email_status).toBe('unknown');
    }

    // Array experience/education preserved without losing entries.
    expect(asha.experience).toContain('role: Backend Engineer');
    expect(asha.experience).toContain('company: ExampleFin');
    expect(asha.experience).toContain('summary: Built payment APIs');
    expect(asha.experience).toContain('CTO at AlphaTech since 2021');
    expect(asha.education).toContain('B.Tech, Example Institute (2016)');
    expect(asha.education).toContain('M.S. Computer Science, Example University (2019)');
    expect(meera.education).toContain('degree: MBBS');
    expect(meera.education).toContain('institution: Example Medical College');
    expect(meera.education).toContain('year: 2015');
    expect(kabir.education).toBeNull();
    expect(kabir.skills).toEqual([]);

    // Source relationships: startup sources (object + bare string + href alias).
    expect(created.db.select().from(startupSources).where(eq(startupSources.startup_id, alpha.id)).all()).toHaveLength(2);
    expect(created.db.select().from(startupSources).where(eq(startupSources.startup_id, beta.id)).all()).toHaveLength(1);
    expect(created.db.select().from(founderSources).where(eq(founderSources.founder_id, asha.id)).all()).toHaveLength(1);
    expect(created.db.select().from(founderSources).where(eq(founderSources.founder_id, meera.id)).all()).toHaveLength(1);
    expect(created.db.select().from(sources).all()).toHaveLength(5);

    // Kabir has no founder-level source → reported, not silently dropped.
    expect(report.missing_founder_sources).toEqual([{ founder_id: kabir.id, founder_name: 'Kabir Shah' }]);
  });

  it('is idempotent when the same nested dataset is imported twice', () => {
    importData(created.db, nestedFixture());
    const second = importData(created.db, nestedFixture());

    expect(second.startups).toEqual({ inserted: 0, updated: 0, skipped: 2, failed: 0 });
    expect(second.founders).toEqual({ inserted: 0, updated: 0, skipped: 3, failed: 0 });
    expect(second.sources).toEqual({ inserted: 0, updated: 0, skipped: 5, failed: 0 });
    expect(second.unresolved_startup_references).toEqual([]);
    expect(second.missing_founder_sources).toHaveLength(1);
    expect(second.missing_founder_sources[0]?.founder_name).toBe('Kabir Shah');

    expect(created.db.select().from(startups).all()).toHaveLength(2);
    expect(created.db.select().from(founders).all()).toHaveLength(3);
    expect(created.db.select().from(sources).all()).toHaveLength(5);
    expect(created.db.select().from(startupSources).all()).toHaveLength(3);
    expect(created.db.select().from(founderSources).all()).toHaveLength(2);
  });

  it('accepts mixed flat + nested payloads without duplicating a founder', () => {
    const payload = {
      startups: [
        {
          name: 'GammaLabs',
          domain: 'gamma.example',
          industry: 'Fintech',
          founders: [
            {
              name: 'Dev Patel',
              email: null,
              linkedin_url: null,
              email_status: 'unknown',
              experience: ['Built ledger systems', 'Led a team of four'],
            },
          ],
        },
      ],
      founders: [
        {
          name: 'Dev Patel',
          email: null,
          linkedin_url: null,
          email_status: 'unknown',
          bio: 'Payments engineer.',
          primary_startup_domain: 'gamma.example',
        },
      ],
    };
    const report = importData(created.db, payload);
    expect(report.founders.failed).toBe(0);
    expect(report.founders.inserted + report.founders.updated).toBe(2);

    const rows = created.db.select().from(founders).where(eq(founders.name, 'Dev Patel')).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.bio).toBe('Payments engineer.');
    expect(rows[0]?.experience).toContain('Built ledger systems');
    expect(rows[0]?.experience).toContain('Led a team of four');
  });

  it('reports unresolved startup references for nested and flat founders', () => {
    const payload = {
      startups: [
        { name: 'DeltaCo', domain: 'delta.example', industry: 'SaaS' },
        {
          // Invalid startup (no name) — its nested founder cannot resolve.
          domain: 'ghost.example',
          founders: [{ name: 'Ghost Founder', email: null, linkedin_url: null }],
        },
      ],
      founders: [
        { name: 'Orphan Founder', email: null, linkedin_url: null, primary_startup_domain: 'nope.example' },
        { name: 'Fine Founder', email: null, linkedin_url: null, primary_startup_domain: 'delta.example' },
      ],
    };
    const report = importData(created.db, payload);

    expect(report.startups).toMatchObject({ inserted: 1, failed: 1 });
    expect(report.founders).toMatchObject({ inserted: 1, failed: 2 });
    expect(report.unresolved_startup_references).toHaveLength(2);
    expect(report.unresolved_startup_references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ founder_identifier: 'Ghost Founder', startup_reference: 'ghost.example' }),
        expect.objectContaining({ founder_identifier: 'Orphan Founder', startup_reference: 'nope.example' }),
      ]),
    );
    // The resolvable founder still imported.
    expect(created.db.select().from(founders).all().map((f) => f.name)).toEqual(['Fine Founder']);
  });

  it('never upgrades a missing email to inferred/verified status', () => {
    const payload = {
      startups: [{ name: 'EtaCo', domain: 'eta.example' }],
      founders: [
        {
          name: 'No Mail',
          email: null,
          linkedin_url: null,
          email_status: 'VERIFIED',
          primary_startup_domain: 'eta.example',
        },
      ],
    };
    const report = importData(created.db, payload);
    expect(report.founders.failed).toBe(0);
    const row = created.db.select().from(founders).all()[0];
    expect(row.email).toBeNull();
    expect(row.email_status).toBe('unknown');
  });
});

describe('formatTextValue', () => {
  it('renders null, strings, arrays and objects losslessly enough for text columns', () => {
    expect(formatTextValue(null)).toBeUndefined();
    expect(formatTextValue(undefined)).toBeUndefined();
    expect(formatTextValue('  hello  ')).toBe('hello');
    expect(formatTextValue(['a', 'b'])).toBe('a\nb');
    expect(formatTextValue([])).toBeUndefined();
    expect(formatTextValue([{ degree: 'B.Tech', year: 2016 }])).toBe('degree: B.Tech; year: 2016');
    expect(formatTextValue({ institution: 'Example U', tags: ['x', 'y'] })).toBe('institution: Example U; tags: x\ny');
  });
});
