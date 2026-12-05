import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig } from '../config.js';
import { openMigratedDb } from '../db/client.js';
import { importData } from '../services/importer.js';

function printReport(report: ReturnType<typeof importData>): void {
  const line = (label: string, c: typeof report.startups) =>
    `${label}: inserted=${c.inserted} updated=${c.updated} skipped=${c.skipped} failed=${c.failed}`;
  console.log(line('startups', report.startups));
  console.log(line('founders', report.founders));
  console.log(line('sources ', report.sources));
  console.log(`unresolved_startup_references: ${report.unresolved_startup_references.length}`);
  for (const ref of report.unresolved_startup_references) {
    console.log(`  unresolved: founder "${ref.founder_identifier}" -> startup "${ref.startup_reference}"`);
  }
  console.log(`missing_founder_sources: ${report.missing_founder_sources.length}`);
  for (const missing of report.missing_founder_sources) {
    console.log(`  missing founder sources: ${missing.founder_name} (${missing.founder_id})`);
  }
  for (const warning of report.warnings) console.log(`warning: ${warning}`);
  for (const error of report.errors) {
    console.log(`error: [${error.section}#${error.index}] ${error.identifier}: ${error.message}`);
  }
}

async function main(): Promise<void> {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Usage: npm run import:data -- path/to/data.json');
    process.exit(2);
  }
  const absolute = resolve(filePath);
  let raw: string;
  try {
    raw = readFileSync(absolute, 'utf8');
  } catch {
    console.error(`Could not read import file: ${absolute}`);
    process.exit(2);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch (err) {
    console.error(`Import file is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  const config = loadConfig();
  const created = openMigratedDb(config.databasePath);
  try {
    const report = importData(created.db, payload);
    printReport(report);
    const failed = report.startups.failed + report.founders.failed + report.sources.failed;
    if (failed > 0) {
      console.error(`Import completed with ${failed} failed record(s); successful records were committed.`);
      process.exitCode = 1;
    } else {
      console.log('Import completed successfully.');
    }
  } finally {
    created.sqlite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
