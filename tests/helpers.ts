import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { buildApp } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openMigratedDb } from '../src/db/client.js';
import { importData } from '../src/services/importer.js';
import type { Mailer } from '../src/services/mailer.js';

export interface TestHarness {
  app: FastifyInstance;
  dbPath: string;
  cleanup: () => Promise<void>;
}

export async function makeApp(opts: { seed?: unknown; configOverrides?: Partial<AppConfig>; mailer?: Mailer } = {}): Promise<TestHarness> {
  const dir = mkdtempSync(join(tmpdir(), 'relay-test-'));
  const dbPath = join(dir, 'test.sqlite');
  if (opts.seed !== undefined) {
    const created = openMigratedDb(dbPath);
    importData(created.db, opts.seed);
    created.sqlite.close();
  }
  const config: AppConfig = {
    ...loadConfig({ DATABASE_PATH: dbPath } as NodeJS.ProcessEnv),
    databasePath: dbPath,
    logLevel: 'silent',
    ...opts.configOverrides,
  };
  const app = await buildApp({
    config,
    logger: false,
    ...(opts.mailer ? { mailer: opts.mailer } : {}),
  } as Parameters<typeof buildApp>[0]);
  return {
    app,
    dbPath,
    cleanup: async () => {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function makePdf(lines: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  lines.forEach((line, i) => {
    page.drawText(line, { x: 40, y: 740 - i * 20, size: 11, font, color: rgb(0, 0, 0) });
  });
  return Buffer.from(await doc.save());
}

export function multipartBody(fieldName: string, filename: string, content: Buffer): { payload: Buffer; contentType: string } {
  const boundary = '----RelayTestBoundary7MA4YWxkTrZu0gW';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: application/pdf\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return { payload: Buffer.concat([head, content, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

export const strongProfile = {
  name: 'Aarav Sharma',
  email: 'aarav@example.com',
  current_role: 'Senior Software Engineer',
  education: 'B.Tech, Example Institute of Technology',
  experience_summary: 'Senior software engineer with 6 years of experience building TypeScript and Node.js services with PostgreSQL.',
  skills: ['System Design', 'API Design'],
  technologies: ['TypeScript', 'Node.js', 'React', 'PostgreSQL'],
  interests: ['Developer tools'],
  preferred_company_stages: ['seed'],
  preferred_industries: ['Fintech'],
  preferred_locations: ['Bangalore'],
};

export function sampleImportData() {
  return {
    startups: [
      {
        name: 'PaySetu',
        domain: 'paysetu.example',
        description: 'PaySetu builds payment-reconciliation APIs for Indian NBFCs.',
        industry: 'Fintech',
        stage: 'seed',
        headquarters: 'Bangalore',
        locations: ['Bangalore', 'Remote'],
        technologies: ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis'],
        sources: [
          {
            url: 'https://example.com/paysetu/profile',
            title: 'PaySetu profile',
            publisher: 'Sample directory',
            source_type: 'company_profile',
          },
        ],
      },
      {
        name: 'SparseCo',
        domain: 'sparse.example',
        industry: 'Logistics',
        stage: 'series-a',
        locations: ['Delhi'],
        technologies: ['Java'],
        sources: [],
      },
    ],
    founders: [
      {
        name: 'Priya Nair',
        designation: 'Co-founder & CTO',
        bio: 'Backend engineer who led payment infrastructure.',
        linkedin_url: 'https://www.linkedin.com/in/priya-nair-sample',
        email_status: 'unknown',
        location: 'Bangalore',
        experience: '8 years in payment systems.',
        skills: ['TypeScript', 'Node.js'],
        primary_startup_domain: 'paysetu.example',
        sources: [
          {
            url: 'https://example.com/priya-nair/profile',
            title: 'Priya Nair profile',
            publisher: 'Sample directory',
            source_type: 'founder_profile',
          },
        ],
      },
      {
        name: 'Sparse Founder',
        linkedin_url: 'https://www.linkedin.com/in/sparse-founder-sample',
        location: 'Delhi',
        skills: ['Rust'],
        primary_startup_domain: 'sparse.example',
        sources: [],
      },
    ],
  };
}
