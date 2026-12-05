const ALIASES: Record<string, string> = {
  js: 'javascript',
  ts: 'typescript',
  nodejs: 'node.js',
  node: 'node.js',
  reactjs: 'react',
  'react.js': 'react',
  vuejs: 'vue',
  postgres: 'postgresql',
  pg: 'postgresql',
  ml: 'machine learning',
  ai: 'artificial intelligence',
  aws: 'amazon web services',
  gcp: 'google cloud platform',
  k8s: 'kubernetes',
  py: 'python',
  golang: 'go',
};

/** Normalizes a single term for comparison: lowercase, trim, unify aliases. */
export function normalizeTerm(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[./]+$/, '')
    .replace(/\s+/g, ' ');
  return ALIASES[cleaned] ?? cleaned;
}

export function normalizeTerms(values: readonly string[] | null | undefined): string[] {
  if (!values) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const term = normalizeTerm(value);
    if (term && !seen.has(term)) {
      seen.add(term);
      out.push(term);
    }
  }
  return out;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'are', 'was',
  'were', 'has', 'have', 'had', 'will', 'would', 'can', 'could', 'their', 'they',
  'them', 'then', 'than', 'also', 'over', 'per', 'via', 'using', 'used', 'use',
  'built', 'build', 'building', 'worked', 'work', 'team', 'years', 'year',
]);

/** Splits free text into normalized content tokens (2+ chars, no stopwords). */
export function tokenize(text: string | null | undefined): string[] {
  if (!text) return [];
  const matches = text.toLowerCase().match(/[a-z0-9][a-z0-9.+#-]*/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const hit of matches) {
    const term = normalizeTerm(hit);
    if (term.length < 2 || STOPWORDS.has(term) || seen.has(term)) continue;
    seen.add(term);
    out.push(term);
  }
  return out;
}

export function intersect(a: readonly string[], b: readonly string[]): string[] {
  const setB = new Set(b);
  return a.filter((x) => setB.has(x));
}

/** Harmonic mean of precision/recall; 0 when either side is empty. */
export function f1(candidate: readonly string[], target: readonly string[]): number {
  if (candidate.length === 0 || target.length === 0) return 0;
  const matched = intersect(candidate, target).length;
  if (matched === 0) return 0;
  const precision = matched / candidate.length;
  const recall = matched / target.length;
  return (2 * precision * recall) / (precision + recall);
}

/** Slugifies a name for stable startup identifiers. */
export function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Extracts a bare hostname/domain from a URL or domain-ish string. */
export function normalizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim().toLowerCase();
  if (!value) return null;
  value = value.replace(/^https?:\/\//, '');
  value = value.split('/')[0] ?? value;
  value = value.replace(/^www\./, '').split(':')[0] ?? value;
  return value || null;
}

export function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '').toLowerCase();
}

export function normalizeLinkedin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\/+$/, '').toLowerCase();
  return cleaned || null;
}
