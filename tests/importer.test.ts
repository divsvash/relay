import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openMigratedDb, type CreatedDb } from '../src/db/client.js';
import { founders, sources, startupSources, startups } from '../src/db/schema.js';
import { importData } from '../src/services/importer.js';
import { sampleImportData } from './helpers.js';

describe('import pipeline', () => {
  let dir: string;
  let created: CreatedDb;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'relay-import-'));
    created = openMigratedDb(join(dir, 'test.sqlite'));
  });
  afterEach(() => {
    created.sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('inserts startups, founders and sources with relationships', () => {
    const report = importData(created.db, sampleImportData());
    expect(report.startups).toMatchObject({ inserted: 2, failed: 0 });
    expect(report.founders).toMatchObject({ inserted: 2, failed: 0 });
    expect(report.sources.inserted).toBeGreaterThanOrEqual(2);

    const startupRows = created.db.select().from(startups).all();
    expect(startupRows).toHaveLength(2);
    const paysetu = startupRows.find((s) => s.domain === 'paysetu.example') as (typeof startupRows)[0];
    expect(paysetu.slug).toBe('paysetu');

    const founderRows = created.db.select().from(founders).all();
    const priya = founderRows.find((f) => f.name === 'Priya Nair') as (typeof founderRows)[0];
    expect(priya.primary_startup_id).toBe(paysetu.id);

    const links = created.db.select().from(startupSources).where(eq(startupSources.startup_id, paysetu.id)).all();
    expect(links).toHaveLength(1);
    expect(created.db.select().from(sources).all().length).toBeGreaterThanOrEqual(2);
  });

  it('is idempotent: re-importing the same payload skips everything', () => {
    importData(created.db, sampleImportData());
    const second = importData(created.db, sampleImportData());
    expect(second.startups).toMatchObject({ inserted: 0, updated: 0, skipped: 2 });
    expect(second.founders).toMatchObject({ inserted: 0, updated: 0, skipped: 2 });
    expect(created.db.select().from(startups).all()).toHaveLength(2);
    expect(created.db.select().from(founders).all()).toHaveLength(2);
  });

  it('preserves existing fields when a later import omits them, and updates changed fields', () => {
    importData(created.db, sampleImportData());
    const patch = {
      startups: [{ name: 'PaySetu', domain: 'paysetu.example', description: 'Updated description.', technologies: ['Go'] }],
      founders: [],
    };
    const report = importData(created.db, patch);
    expect(report.startups.updated).toBe(1);

    const row = created.db.select().from(startups).all().find((s) => s.domain === 'paysetu.example') as (typeof startupRows)[0];
    expect(row.description).toBe('Updated description.');
    expect(row.technologies).toEqual(['Go']);
    expect(row.industry).toBe('Fintech'); // omitted in patch, preserved
    expect(row.headquarters).toBe('Bangalore');
  });

  it('upserts founders by normalized LinkedIn URL without duplicating', () => {
    importData(created.db, sampleImportData());
    const again = {
      startups: [],
      founders: [
        {
          name: 'Priya Nair',
          linkedin_url: 'HTTPS://www.LinkedIn.com/in/Priya-Nair-Sample/',
          bio: 'Updated bio.',
          primary_startup_domain: 'paysetu.example',
        },
      ],
    };
    const report = importData(created.db, again);
    expect(report.founders.updated).toBe(1);
    const rows = created.db.select().from(founders).where(eq(founders.name, 'Priya Nair')).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.bio).toBe('Updated bio.');
  });

  it('continues past invalid records and reports partial failures', () => {
    const payload = {
      startups: [
        { name: 'GoodCo', domain: 'good.example', industry: 'SaaS' },
        { domain: 'missing-name.example' }, // invalid: no name
        { name: 'BadYearCo', domain: 'bad.example', founded_year: 'not-a-year' },
      ],
      founders: [
        { name: 'Valid Founder', linkedin_url: 'https://www.linkedin.com/in/valid-sample', primary_startup_domain: 'good.example' },
        { name: 'Ghost Founder', primary_startup_domain: 'does-not-exist.example' },
        { name: 'Bad Email', email: 'nope', primary_startup_domain: 'good.example' },
      ],
    };
    const report = importData(created.db, payload);
    expect(report.startups.inserted).toBeGreaterThanOrEqual(1);
    expect(report.startups.failed).toBeGreaterThanOrEqual(1);
    expect(report.founders.inserted).toBe(1);
    expect(report.founders.failed).toBe(2);
    expect(report.errors.length).toBeGreaterThanOrEqual(3);
    // Database still coherent: the valid records committed.
    expect(created.db.select().from(startups).all().some((s) => s.domain === 'good.example')).toBe(true);
    expect(created.db.select().from(founders).all().some((f) => f.name === 'Valid Founder')).toBe(true);
  });
});
