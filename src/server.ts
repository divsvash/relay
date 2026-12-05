import 'dotenv/config';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp({ config });
  await app.listen({ port: config.port, host: config.host });
  app.log.info(`Relay backend listening on ${config.host}:${config.port} (db: ${config.databasePath})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
