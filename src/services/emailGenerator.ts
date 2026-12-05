import type { CandidateProfile, EvidenceReference, Founder, Source, Startup } from '../db/schema.js';
import { intersect, normalizeTerms } from '../lib/normalize.js';
import { computeMatch, type MatchResult } from './matching.js';

/**
 * Email generation behind an interface so a local model can be introduced
 * later without changing callers. The initial implementation is a
 * deterministic template that only states facts present in stored records;
 * it refuses (insufficient-evidence) rather than inventing personalisation.
 */
export interface EmailGenerationInput {
  candidate: CandidateProfile;
  founder: Founder;
  startup: Startup | null;
  founderSources?: Source[];
  startupSources?: Source[];
}

export interface GeneratedEmail {
  subject: string;
  body: string;
  personalization_evidence: EvidenceReference[];
  match: MatchResult;
}

export type GenerationResult =
  | { ok: true; email: GeneratedEmail }
  | { ok: false; reason: 'insufficient_evidence'; gaps: string[]; match: MatchResult };

export interface EmailGenerator {
  generate(input: EmailGenerationInput): GenerationResult;
}

const truncate = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

const DISPLAY_NAMES: Record<string, string> = {
  'node.js': 'Node.js',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  mongodb: 'MongoDB',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  aws: 'AWS',
  'amazon web services': 'AWS',
};

const displayTerm = (term: string): string =>
  DISPLAY_NAMES[term] ?? term.replace(/(^|\b)\w/g, (c) => c.toUpperCase());

function firstSentence(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const match = cleaned.match(/^[^.!?]+[.!?]?/);
  return (match?.[0] ?? cleaned).trim();
}

export class TemplateEmailGenerator implements EmailGenerator {
  generate(input: EmailGenerationInput): GenerationResult {
    const { candidate, founder, startup } = input;
    const founderSources = input.founderSources ?? [];
    const startupSources = input.startupSources ?? [];
    const match = computeMatch(candidate, founder, startup, { founderSources, startupSources });

    const gaps: string[] = [];

    // Strongest candidate/founder-or-startup technical overlap.
    const candidateTech = normalizeTerms([...candidate.skills, ...candidate.technologies]);
    const targetTech = normalizeTerms([...(startup?.technologies ?? []), ...founder.skills]);
    const techOverlap = intersect(candidateTech, targetTech).slice(0, 3);

    // Genuine shared ground can also come from industry preference or from
    // candidate terms appearing in the founder's own background text. Real
    // research datasets often describe products ("API tooling") rather than
    // stacks, so a technical-term overlap is not the only honest basis for
    // a draft — but at least one evidenced overlap is always required.
    const industryOverlap =
      startup?.industry &&
      normalizeTerms(candidate.preferred_industries).some((p) => {
        const ind = (startup.industry as string).trim().toLowerCase();
        return p === ind || p.includes(ind) || ind.includes(p);
      });
    const founderText = `${founder.bio ?? ''} ${founder.experience ?? ''}`.toLowerCase();
    const founderTextOverlap = candidateTech
      .filter((term) => founderText.includes(term) || term.split(/\s+/).some((token) => token.length >= 4 && founderText.includes(token)))
      .slice(0, 3);
    const overlapKind: 'technical' | 'industry' | 'founder-background' | null =
      techOverlap.length > 0
        ? 'technical'
        : industryOverlap
          ? 'industry'
          : founderTextOverlap.length > 0
            ? 'founder-background'
            : null;
    if (overlapKind === null) {
      gaps.push(
        'No genuine overlap was found: no shared technical terms, no industry-preference match, and no candidate terms in the founder background.',
      );
    }

    // A specific, sourced fact about the founder or startup.
    const startupFact: EvidenceReference[] = [];
    if (startup?.description) {
      startupFact.push({
        kind: 'startup', id: startup.id, field: 'description',
        value: truncate(firstSentence(startup.description), 240),
      });
    }
    if (startup?.industry) {
      startupFact.push({ kind: 'startup', id: startup.id, field: 'industry', value: startup.industry });
    }
    for (const s of startupSources) {
      startupFact.push({ kind: 'source', id: s.id, field: 'startup_sources', value: s.title ?? s.url, url: s.url });
    }
    if (!startup) {
      gaps.push('No startup is linked to this founder, so no startup fact can be referenced.');
    } else if (startupFact.length === 0) {
      gaps.push('No sourced fact (description, industry or source) is stored for this startup.');
    }

    // Candidate experience evidence: professional summary first, then the
    // legacy summary, then the most recent structured employment entry.
    const firstEmployment = (candidate.employment_history ?? [])[0];
    const employmentText = firstEmployment
      ? [firstEmployment.role, firstEmployment.organization ? `at ${firstEmployment.organization}` : null, firstEmployment.description]
          .filter(Boolean)
          .join(' — ')
      : '';
    const experience = (
      candidate.professional_summary?.trim() ||
      candidate.experience_summary.trim() ||
      employmentText
    ).trim();
    const role = candidate.current_role.trim();
    if (!experience && !role) {
      gaps.push('Candidate current role, professional summary and employment history are all empty.');
    }

    if (gaps.length > 0) {
      return { ok: false, reason: 'insufficient_evidence', gaps, match };
    }

    const evidence: EvidenceReference[] = [
      ...techOverlap.map<EvidenceReference>((term) => ({
        kind: 'candidate', id: candidate.id, field: 'skills/technologies', value: term,
      })),
      ...startupFact,
      {
        kind: 'candidate', id: candidate.id, field: 'experience_summary',
        value: truncate(experience || role, 240),
      },
    ];
    if (industryOverlap && startup?.industry) {
      evidence.push({ kind: 'startup', id: startup.id, field: 'industry', value: startup.industry });
    }
    if (overlapKind === 'founder-background') {
      for (const term of founderTextOverlap) {
        evidence.push({ kind: 'founder', id: founder.id, field: 'bio/experience', value: term });
      }
    }
    for (const s of founderSources) {
      evidence.push({ kind: 'source', id: s.id, field: 'founder_sources', value: s.title ?? s.url, url: s.url });
    }

    const founderFirstName = (founder.name.trim().split(/\s+/)[0] ?? founder.name).trim();
    const candidateName = candidate.name.trim() || 'I';
    const startupName = startup?.name ?? 'your startup';
    const factSentence = startup?.description
      ? firstSentence(startup.description)
      : startup?.industry
        ? `your work in ${startup.industry}`
        : '';

    const displayOverlap = techOverlap.map(displayTerm).join(', ');
    const subject =
      overlapKind === 'technical'
        ? `Introduction — ${displayOverlap} experience relevant to ${startupName}`
        : `Introduction — ${role || 'software engineering'} experience relevant to ${startupName}`;

    const experienceSentence = experience
      ? truncate(firstSentence(experience), 220)
      : `I currently work as ${role}, building production software.`;

    const overlapSentence =
      overlapKind === 'technical' && industryOverlap && startup?.industry
        ? `The overlap I noticed is ${displayOverlap} experience alongside an interest in ${startup.industry}, which matches ${startupName}'s focus.`
        : overlapKind === 'technical'
          ? `I noticed the overlap between my experience and ${startupName}'s stack, particularly around ${displayOverlap}.`
          : overlapKind === 'industry' && startup?.industry
            ? `The overlap I noticed is my background as ${role || 'a software engineer'} alongside a preference for ${startup.industry}, which matches ${startupName}'s focus.`
            : `I noticed terms from my background — ${founderTextOverlap.map(displayTerm).join(', ')} — in your background, which is part of what drew me to ${startupName}.`;

    const body = [
      `Hi ${founderFirstName},`,
      '',
      `I came across ${startupName}${factSentence ? ` — ${factSentence}` : ''} ${overlapSentence}`,
      '',
      `Relevant background: ${experienceSentence}`,
      '',
      `I would welcome a brief, informal conversation about engineering at ${startupName} and whether my experience could be useful to the team. Would a 20-minute call sometime next week work for you? Happy to work around your schedule.`,
      '',
      `Thanks for your time,`,
      `${candidateName}`,
    ].join('\n');

    return {
      ok: true,
      email: { subject, body, personalization_evidence: evidence, match },
    };
  }
}

export const defaultEmailGenerator: EmailGenerator = new TemplateEmailGenerator();
