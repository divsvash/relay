import 'dotenv/config';
import { loadConfig } from '../config.js';
import { openMigratedDb } from './client.js';

const config = loadConfig();
const created = openMigratedDb(config.databasePath);
console.log(`Migrations applied to ${config.databasePath}`);
created.sqlite.close();
