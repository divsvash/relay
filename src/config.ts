export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
}

export interface MatchWeightsConfig {
  technical_skill_overlap: number;
  industry_domain_relevance: number;
  experience_stage_fit: number;
  founder_background_overlap: number;
  location_preferences: number;
}

export interface AppConfig {
  port: number;
  host: string;
  logLevel: string;
  databasePath: string;
  corsOrigins: string[];
  testEmail?: string;
  smtp: SmtpConfig | null;
  matchWeights?: MatchWeightsConfig;
}

export function parseMatchWeights(raw: string | undefined): MatchWeightsConfig | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const keys: Array<keyof MatchWeightsConfig> = [
      'technical_skill_overlap',
      'industry_domain_relevance',
      'experience_stage_fit',
      'founder_background_overlap',
      'location_preferences',
    ];
    const out = {} as MatchWeightsConfig;
    for (const key of keys) {
      const v = parsed[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return undefined;
      out[key] = v;
    }
    return out;
  } catch {
    return undefined;
  }
}

function parsePort(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Normalizes DATABASE_URL (file:…) or DATABASE_PATH into a filesystem path. */
export function resolveDatabasePath(env: NodeJS.ProcessEnv): string {
  const raw = env.DATABASE_PATH ?? env.DATABASE_URL ?? './data/relay.sqlite';
  if (raw === ':memory:' || raw === 'file::memory:') return ':memory:';
  return raw.startsWith('file:') ? raw.slice('file:'.length) : raw;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const smtpHost = env.SMTP_HOST?.trim();
  const smtpFrom = env.SMTP_FROM?.trim();
  const smtp: SmtpConfig | null =
    smtpHost && smtpFrom
      ? {
          host: smtpHost,
          port: parsePort(env.SMTP_PORT, 587),
          ...(env.SMTP_USER ? { user: env.SMTP_USER } : {}),
          ...(env.SMTP_PASS ? { pass: env.SMTP_PASS } : {}),
          from: smtpFrom,
        }
      : null;

  return {
    port: parsePort(env.PORT, 3000),
    host: env.HOST ?? '0.0.0.0',
    logLevel: env.LOG_LEVEL ?? 'info',
    databasePath: resolveDatabasePath(env),
    corsOrigins: (env.CORS_ORIGIN ?? 'http://localhost:5173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    ...(env.TEST_EMAIL ? { testEmail: env.TEST_EMAIL.trim() } : {}),
    smtp,
    ...(parseMatchWeights(env.MATCH_WEIGHTS) ? { matchWeights: parseMatchWeights(env.MATCH_WEIGHTS) } : {}),
  };
}
