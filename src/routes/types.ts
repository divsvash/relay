import type { AppConfig } from '../config.js';
import type { Db } from '../db/client.js';
import type { EmailGenerator } from '../services/emailGenerator.js';
import type { Mailer } from '../services/mailer.js';
import type { MatchWeights } from '../services/matching.js';

export interface RouteContext {
  db: Db;
  config: AppConfig;
  mailer: Mailer;
  emailGenerator: EmailGenerator;
  weights?: MatchWeights;
}
