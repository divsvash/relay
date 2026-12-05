import type { CandidateProfile, EvidenceReference, Founder, Source, Startup } from '../db/schema.js';
import { f1, intersect, normalizeTerms, tokenize } from '../lib/normalize.js';

/**
 * Deterministic, explainable matching.
 *
 * Weights sum to 100 by default but may be supplied by the caller. Missing
 * data never earns points: a dimension with insufficient evidence on either
 * side is reported as `available: false` with `score: null`, and the overall
 * score is the weighted average renormalized over available dimensions only.
 * Coverage (share of total weight that had evidence) is always exposed so a
 * high score built on sparse evidence is visibly low-coverage.
 */
export interface MatchWeights {
  technical_skill_overlap: number;
  industry_domain_relevance: number;
  experience_stage_fit: number;
  founder_background_overlap: number;
  location_preferences: number;
}

export const DEFAULT_WEIGHTS: MatchWeights = {
  technical_skill_overlap: 30,
  industry_domain_relevance: 20,
  experience_stage_fit: 20,
  founder_background_overlap: 15,
  location_preferences: 15,
};

export type DimensionName = keyof MatchWeights;

export interface DimensionResult {
  /** 0-100, or null when there was insufficient evidence to score. */
  score: number | null;
  weight: number;
  available: boolean;
  summary: string;
  matched: string[];
  evidence: EvidenceReference[];
}

export interface MatchResult {
  overall_score: number;
  coverage_percent: number;
  score_breakdown: {
    dimensions: Record<DimensionName, DimensionResult>;
    weights: MatchWeights;
  };
  match_reasons: string[];
  weak_dimensions: DimensionName[];
  missing_dimensions: DimensionName[];
  evidence_references: EvidenceReference[];
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

function dedupeEvidence(items: EvidenceReference[]): EvidenceReference[] {
  const seen = new Set<string>();
  const out: EvidenceReference[] = [];
  for (const item of items) {
    const key = `${item.kind}|${item.id ?? ''}|${item.field}|${item.value}|${item.url ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function unavailable(name: DimensionName, weight: number, summary: string): DimensionResult {
  return { score: null, weight, available: false, summary, matched: [], evidence: [] };
}

type CandidateLevel = 'senior' | 'mid' | 'junior';

export function detectCandidateLevel(candidate: CandidateProfile): CandidateLevel | null {
  // Structured profile first: summary + employment entries (old profiles
  // without structured fields fall back to the legacy summary text).
  const employmentText = (candidate.employment_history ?? [])
    .map((e) => `${e.role ?? ''} ${e.organization ?? ''} ${e.dates ?? ''} ${e.description ?? ''}`)
    .join(' ');
  const text = `${candidate.current_role} ${candidate.professional_summary ?? ''} ${candidate.experience_summary} ${employmentText}`.toLowerCase();
  if (!text.trim()) return null;
  const yearsMatch = text.match(/(\d{1,2})\+?\s*(?:years?|yrs?)\b/);
  const years = yearsMatch ? Number(yearsMatch[1]) : null;
  const seniorKeywords = ['senior', 'staff', 'principal', 'lead', 'architect', 'head of', 'manager'];
  const juniorKeywords = ['junior', 'intern', 'fresher', 'entry-level', 'entry level', 'graduate'];
  if (seniorKeywords.some((k) => text.includes(k)) || (years !== null && years >= 6)) return 'senior';
  if (juniorKeywords.some((k) => text.includes(k))) return 'junior';
  if (years !== null) {
    if (years >= 3) return 'mid';
    return 'junior';
  }
  if (/(engineer|developer|scientist|designer|analyst)/.test(text)) return 'mid';
  return null;
}

function stageCategory(stage: string | null | undefined): 'early' | 'growth' | 'late' | null {
  if (!stage) return null;
  // Research datasets use free-text stages ("Series D (Aug 2021, per Wikipedia)"),
  // so normalize punctuation/casing before pattern checks.
  const s = stage.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\bseries ([def])\b/.test(s) || s.includes('late') || s.includes('public') || s.includes('ipo')) return 'late';
  if (/\bpre ?seed\b/.test(s) || s.includes('idea') || /\bseed\b/.test(s)) return 'early';
  if (/\bseries ([abc])\b/.test(s) || s.includes('growth')) return 'growth';
  if (/\bseries\b/.test(s)) return 'growth';
  return null;
}

const LEVEL_STAGE_SCORE: Record<string, Record<CandidateLevel, number>> = {
  early: { senior: 85, mid: 100, junior: 75 },
  growth: { senior: 100, mid: 90, junior: 55 },
  late: { senior: 100, mid: 75, junior: 45 },
};

export function computeMatch(
  candidate: CandidateProfile,
  founder: Founder,
  startup: Startup | null,
  opts: {
    weights?: MatchWeights;
    founderSources?: Source[];
    startupSources?: Source[];
  } = {},
): MatchResult {
  const weights = opts.weights ?? DEFAULT_WEIGHTS;
  const founderSources = opts.founderSources ?? [];
  const startupSources = opts.startupSources ?? [];
  const dimensions = {} as Record<DimensionName, DimensionResult>;

  const sourceEvidence = (kind: 'founder' | 'startup', list: Source[]): EvidenceReference[] =>
    list.map((s) => ({
      kind: 'source' as const,
      id: s.id,
      field: kind === 'founder' ? 'founder_sources' : 'startup_sources',
      value: s.title ?? s.url,
      url: s.url,
    }));

  // ---- Technical skill overlap (30%) --------------------------------------
  const candidateTech = normalizeTerms([
    ...candidate.skills,
    ...candidate.technologies,
    ...(candidate.projects ?? []).flatMap((p) => p.technologies ?? []),
  ]);
  const targetTech = normalizeTerms([
    ...(startup?.technologies ?? []),
    ...founder.skills,
  ]);
  if (candidateTech.length === 0 || targetTech.length === 0) {
    dimensions.technical_skill_overlap = unavailable(
      'technical_skill_overlap',
      weights.technical_skill_overlap,
      'Technical overlap could not be assessed: candidate skills/technologies or startup technologies/founder skills are missing.',
    );
  } else {
    const matched = intersect(candidateTech, targetTech);
    const score = round2(f1(candidateTech, targetTech) * 100);
    dimensions.technical_skill_overlap = {
      score,
      weight: weights.technical_skill_overlap,
      available: true,
      summary:
        matched.length > 0
          ? `Shared technical terms: ${matched.join(', ')}.`
          : 'No technical terms overlap between candidate and startup/founder.',
      matched,
      evidence: [
        ...matched.map<EvidenceReference>((term) => ({
          kind: 'candidate',
          id: candidate.id,
          field: 'skills/technologies',
          value: term,
        })),
        ...(startup
          ? [{ kind: 'startup' as const, id: startup.id, field: 'technologies', value: startup.technologies.join(', ') || startup.name }]
          : []),
        ...sourceEvidence('startup', startupSources),
      ],
    };
  }

  // ---- Industry / domain relevance (20%) ----------------------------------
  const preferredIndustries = normalizeTerms(candidate.preferred_industries);
  const startupIndustry = startup?.industry ? [startup.industry.trim().toLowerCase()] : [];
  if (preferredIndustries.length === 0 || startupIndustry.length === 0 || !startup) {
    dimensions.industry_domain_relevance = unavailable(
      'industry_domain_relevance',
      weights.industry_domain_relevance,
      'Industry relevance could not be assessed: candidate preferred industries or startup industry is missing.',
    );
  } else {
    const industry = startupIndustry[0] as string;
    const exact = preferredIndustries.some((p) => p === industry || p.includes(industry) || industry.includes(p));
    let score = 0;
    if (exact) {
      score = 100;
    } else {
      const prefTokens = tokenize(candidate.preferred_industries.join(' '));
      const industryTokens = tokenize(industry);
      const overlap = intersect(prefTokens, industryTokens).length;
      if (overlap > 0 && (prefTokens.length > 0 || industryTokens.length > 0)) {
        const union = new Set([...prefTokens, ...industryTokens]).size;
        score = round2((overlap / union) * 100);
      }
    }
    dimensions.industry_domain_relevance = {
      score,
      weight: weights.industry_domain_relevance,
      available: true,
      summary: exact
        ? `Startup industry "${startup.industry}" matches a preferred industry.`
        : score > 0
          ? `Partial industry overlap for "${startup.industry}".`
          : `Startup industry "${startup.industry}" does not overlap candidate preferences (${candidate.preferred_industries.join(', ')}).`,
      matched: exact ? [industry] : [],
      evidence: [
        { kind: 'candidate', id: candidate.id, field: 'preferred_industries', value: candidate.preferred_industries.join(', ') },
        { kind: 'startup', id: startup.id, field: 'industry', value: startup.industry ?? '' },
        ...sourceEvidence('startup', startupSources),
      ],
    };
  }

  // ---- Experience vs startup stage (20%) ----------------------------------
  const level = detectCandidateLevel(candidate);
  const category = stageCategory(startup?.stage);
  if (!level || !startup || !category) {
    dimensions.experience_stage_fit = unavailable(
      'experience_stage_fit',
      weights.experience_stage_fit,
      'Experience-to-stage fit could not be assessed: candidate experience level or a recognized startup stage is missing.',
    );
  } else {
    const score = LEVEL_STAGE_SCORE[category]?.[level] ?? 0;
    dimensions.experience_stage_fit = {
      score,
      weight: weights.experience_stage_fit,
      available: true,
      summary: `Candidate level detected as "${level}" from current role/experience; startup stage "${startup.stage}" is a ${category}-stage company.`,
      matched: [level, category],
      evidence: [
        {
          kind: 'candidate',
          id: candidate.id,
          field: 'current_role/experience_summary',
          value: `${candidate.current_role} — ${candidate.experience_summary}`.slice(0, 300),
        },
        { kind: 'startup', id: startup.id, field: 'stage', value: startup.stage ?? '' },
        ...sourceEvidence('startup', startupSources),
      ],
    };
  }

  // ---- Founder background overlap (15%) -----------------------------------
  const candidateSkills = normalizeTerms([
    ...candidate.skills,
    ...candidate.technologies,
    ...candidate.interests,
    ...(candidate.projects ?? []).flatMap((p) => p.technologies ?? []),
  ]);
  const founderSkills = normalizeTerms(founder.skills);
  if (candidateSkills.length === 0 || (founderSkills.length === 0 && !founder.bio && !founder.experience)) {
    dimensions.founder_background_overlap = unavailable(
      'founder_background_overlap',
      weights.founder_background_overlap,
      'Founder background overlap could not be assessed: candidate skills or founder skills/background are missing.',
    );
  } else if (founderSkills.length > 0) {
    const matched = intersect(candidateSkills, founderSkills);
    dimensions.founder_background_overlap = {
      score: round2(f1(candidateSkills, founderSkills) * 100),
      weight: weights.founder_background_overlap,
      available: true,
      summary:
        matched.length > 0
          ? `Founder skills overlap on: ${matched.join(', ')}.`
          : 'No overlap between candidate skills and founder skills.',
      matched,
      evidence: [
        ...matched.map<EvidenceReference>((term) => ({
          kind: 'founder',
          id: founder.id,
          field: 'skills',
          value: term,
        })),
        ...sourceEvidence('founder', founderSources),
      ],
    };
  } else {
    const founderText = `${founder.bio ?? ''} ${founder.experience ?? ''}`.toLowerCase();
    const matched = candidateSkills.filter((term) => founderText.includes(term));
    dimensions.founder_background_overlap = {
      score: candidateSkills.length ? round2((matched.length / candidateSkills.length) * 100) : 0,
      weight: weights.founder_background_overlap,
      available: true,
      summary:
        matched.length > 0
          ? `Candidate terms appear in founder background: ${matched.join(', ')}.`
          : 'No candidate terms appear in the founder background text.',
      matched,
      evidence: [
        ...matched.map<EvidenceReference>((term) => ({
          kind: 'founder',
          id: founder.id,
          field: 'bio/experience',
          value: term,
        })),
        ...sourceEvidence('founder', founderSources),
      ],
    };
  }

  // ---- Location & career preferences (15%) --------------------------------
  const subScores: number[] = [];
  const subEvidence: EvidenceReference[] = [];
  const subMatched: string[] = [];
  const prefLocations = normalizeTerms(candidate.preferred_locations);
  const targetLocations = normalizeTerms([
    ...(startup?.locations ?? []),
    startup?.headquarters ?? '',
    founder.location ?? '',
  ]);
  if (prefLocations.length > 0 && targetLocations.length > 0) {
    const hit = prefLocations.some((pref) =>
      targetLocations.some(
        (t) => t === pref || t.includes(pref) || pref.includes(t) || intersect(tokenize(pref), tokenize(t)).length > 0,
      ),
    );
    subScores.push(hit ? 100 : 0);
    if (hit) subMatched.push('location');
    subEvidence.push(
      { kind: 'candidate', id: candidate.id, field: 'preferred_locations', value: candidate.preferred_locations.join(', ') },
      {
        kind: 'startup',
        id: startup?.id ?? null,
        field: 'locations/headquarters',
        value: [...(startup?.locations ?? []), startup?.headquarters ?? '', founder.location ?? ''].filter(Boolean).join(', '),
      },
    );
  }
  const prefStages = normalizeTerms(candidate.preferred_company_stages);
  if (prefStages.length > 0 && startup?.stage) {
    // Compare punctuation-insensitively: "series-a" should match "Series A (2020)".
    const squish = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
    const stageNorm = squish(startup.stage);
    const hit = prefStages.some((p) => {
      const pref = squish(p);
      return pref === stageNorm || pref.includes(stageNorm) || stageNorm.includes(pref);
    });
    subScores.push(hit ? 100 : 0);
    if (hit) subMatched.push('stage preference');
    subEvidence.push(
      { kind: 'candidate', id: candidate.id, field: 'preferred_company_stages', value: candidate.preferred_company_stages.join(', ') },
      { kind: 'startup', id: startup.id, field: 'stage', value: startup.stage },
    );
  }
  if (subScores.length === 0) {
    dimensions.location_preferences = unavailable(
      'location_preferences',
      weights.location_preferences,
      'Location/stage preferences could not be assessed: candidate preferences or startup/founder location and stage are missing.',
    );
  } else {
    dimensions.location_preferences = {
      score: round2(subScores.reduce((a, b) => a + b, 0) / subScores.length),
      weight: weights.location_preferences,
      available: true,
      summary: subMatched.length
        ? `Preference overlap on: ${subMatched.join(', ')}.`
        : 'Candidate location/stage preferences do not match this startup.',
      matched: subMatched,
      evidence: subEvidence,
    };
  }

  // ---- Combine -------------------------------------------------------------
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0) || 100;
  let weightedSum = 0;
  let availableWeight = 0;
  const matchReasons: string[] = [];
  const weak: DimensionName[] = [];
  const missing: DimensionName[] = [];
  (Object.keys(dimensions) as DimensionName[]).forEach((name) => {
    const dim = dimensions[name];
    if (!dim.available || dim.score === null) {
      missing.push(name);
      return;
    }
    weightedSum += dim.score * dim.weight;
    availableWeight += dim.weight;
    if (dim.score >= 40) matchReasons.push(dim.summary);
    else weak.push(name);
  });

  const overall = availableWeight > 0 ? round2(weightedSum / availableWeight) : 0;
  const coverage = round2((availableWeight / totalWeight) * 100);

  const allEvidence = dedupeEvidence(
    (Object.values(dimensions) as DimensionResult[]).flatMap((d) => d.evidence),
  );

  return {
    overall_score: overall,
    coverage_percent: coverage,
    score_breakdown: { dimensions, weights },
    match_reasons: matchReasons,
    weak_dimensions: weak,
    missing_dimensions: missing,
    evidence_references: allEvidence,
  };
}
