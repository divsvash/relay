import type { DimensionName } from './types.js';

export const DIMENSION_LABELS: Record<DimensionName, string> = {
  technical_skill_overlap: 'Technical skill overlap',
  industry_domain_relevance: 'Industry relevance',
  experience_stage_fit: 'Experience vs. stage',
  founder_background_overlap: 'Founder background overlap',
  location_preferences: 'Location and preferences',
};

export const DIMENSION_ORDER: DimensionName[] = [
  'technical_skill_overlap',
  'industry_domain_relevance',
  'experience_stage_fit',
  'founder_background_overlap',
  'location_preferences',
];

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diffMs = Date.now() - then;
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(iso);
}

export function scoreLabel(score: number): string {
  if (score >= 80) return 'Strong match';
  if (score >= 60) return 'Good match';
  if (score >= 40) return 'Moderate match';
  return 'Weak match';
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function titleCaseTerm(term: string): string {
  const known: Record<string, string> = {
    'node.js': 'Node.js',
    postgresql: 'PostgreSQL',
    mysql: 'MySQL',
    mongodb: 'MongoDB',
    javascript: 'JavaScript',
    typescript: 'TypeScript',
    aws: 'AWS',
  };
  return known[term] ?? term.replace(/(^|\b)\w/g, (c) => c.toUpperCase());
}
