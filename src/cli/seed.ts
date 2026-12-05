import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { openMigratedDb } from '../db/client.js';
import { importData } from '../services/importer.js';
import { getSingletonProfile, upsertSingletonProfile } from '../services/store.js';

function seedFilePath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(process.cwd(), 'data', 'seed.json'),
    resolve(here, '../../data/seed.json'),
    resolve(here, '../../../data/seed.json'),
  ];
  return candidates.find((c) => {
    try {
      readFileSync(c, 'utf8');
      return true;
    } catch {
      return false;
    }
  }) ?? candidates[0] as string;
}

const SAMPLE_PROFILE = {
  name: 'Aarav Sharma',
  email: 'aarav.sharma@example.com',
  current_role: 'Senior Software Engineer',
  education: 'B.Tech, Computer Science — Example Institute of Technology (2018)',
  experience_summary:
    'Senior software engineer with 6 years of experience building TypeScript and Node.js services, React frontends, and PostgreSQL-backed products for early-stage startups.',
  skills: ['System Design', 'API Design', 'CI/CD', 'Testing'],
  technologies: ['TypeScript', 'Node.js', 'React', 'PostgreSQL', 'Redis', 'Docker', 'AWS'],
  interests: ['Developer tools', 'Fintech infrastructure', 'AI-assisted engineering'],
  preferred_company_stages: ['seed', 'series-a'],
  preferred_industries: ['Fintech', 'SaaS', 'HealthTech'],
  preferred_locations: ['Bangalore', 'Remote'],
};

async function main(): Promise<void> {
  const config = loadConfig();
  const created = openMigratedDb(config.databasePath);
  try {
    const raw = readFileSync(seedFilePath(), 'utf8');
    const payload = JSON.parse(raw) as unknown;
    const report = importData(created.db, payload);
    console.log(
      `startups inserted=${report.startups.inserted} updated=${report.startups.updated} skipped=${report.startups.skipped} failed=${report.startups.failed}`,
    );
    console.log(
      `founders inserted=${report.founders.inserted} updated=${report.founders.updated} skipped=${report.founders.skipped} failed=${report.founders.failed}`,
    );
    console.log(
      `sources  inserted=${report.sources.inserted} updated=${report.sources.updated} skipped=${report.sources.skipped} failed=${report.sources.failed}`,
    );
    for (const error of report.errors) {
      console.error(`error: [${error.section}#${error.index}] ${error.identifier}: ${error.message}`);
    }

    if (!getSingletonProfile(created.db)) {
      upsertSingletonProfile(created.db, SAMPLE_PROFILE);
      console.log('Seeded sample candidate profile.');
    } else {
      console.log('Candidate profile already exists; left unchanged.');
    }
    console.log('Seed complete. Sample data is illustrative — replace it via import:data with sourced records.');
  } finally {
    created.sqlite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
