/**
 * Deterministic, heuristic resume text extraction.
 *
 * This intentionally does NOT invent information: every field is either
 * extracted from visible text with a stated confidence, or reported as
 * not found. A curated technology/skills dictionary plus section-aware
 * parsing handles common resume layouts; unusual layouts may yield
 * low-confidence or missing fields, which the caller can correct by
 * editing the profile.
 */

export type ExtractionStatus = 'extracted' | 'not_found';
export type Confidence = 'high' | 'medium' | 'low';

export interface EmploymentEntry {
  role: string | null;
  organization: string | null;
  dates: string | null;
  description: string | null;
}

export interface ProjectEntry {
  name: string | null;
  description: string | null;
  technologies: string[];
}

export interface EducationEntry {
  institution: string | null;
  degree: string | null;
  specialization: string | null;
  dates: string | null;
  cgpa: string | null;
}

/** Provenance for one extracted field. */
export interface ExtractedFieldMeta {
  confidence: Confidence;
  status: ExtractionStatus;
  /** Canonical section the value came from, e.g. "skills" or "_preamble". */
  source_section: string | null;
  /** Short evidence snippet (the source line(s) the value came from). */
  evidence: string | null;
  requires_confirmation: boolean;
}

export interface ExtractionConflict {
  field: string;
  values: string[];
  message: string;
}

/**
 * Semantic extraction result. Legacy top-level fields are retained for
 * backward compatibility (`experience_summary` mirrors the professional
 * summary, `education` a synthesized line per education entry); the
 * structured fields are the concepts the profile persists distinctly.
 */
export interface ResumeExtraction {
  name: string | null;
  email: string | null;
  location: string | null;
  current_role: string | null;
  professional_summary: string | null;
  employment_history: EmploymentEntry[];
  projects: ProjectEntry[];
  education: string | null;
  education_details: EducationEntry[];
  skills: string[];
  technologies: string[];
  certifications: string[];
  achievements: string[];
  experience_summary: string | null;
  interests: string[];
  confidence: Record<string, Confidence>;
  extraction_status: Record<string, ExtractionStatus>;
  fields: Record<string, ExtractedFieldMeta>;
  conflicts: ExtractionConflict[];
  warnings: string[];
}

interface KnownTerm {
  term: string;
  kind: 'technology' | 'skill';
}

// Curated dictionary: canonical spelling maps to regex with word-ish boundaries.
const KNOWN_TERMS: Array<{ canonical: string; kind: KnownTerm['kind']; pattern: RegExp }> = [
  // Languages
  { canonical: 'JavaScript', kind: 'technology', pattern: /\bjavascript\b/i },
  { canonical: 'TypeScript', kind: 'technology', pattern: /\btypescript\b/i },
  { canonical: 'Python', kind: 'technology', pattern: /\bpython\b/i },
  { canonical: 'Java', kind: 'technology', pattern: /\bjava\b(?!script)/i },
  { canonical: 'Go', kind: 'technology', pattern: /\bgolang\b|\bgo programming\b|(?<![a-z])go(?![a-z])/i },
  { canonical: 'Rust', kind: 'technology', pattern: /\brust\b/i },
  { canonical: 'C++', kind: 'technology', pattern: /\bc\+\+/i },
  { canonical: 'C#', kind: 'technology', pattern: /\bc#\b/i },
  { canonical: 'Ruby', kind: 'technology', pattern: /\bruby\b/i },
  { canonical: 'PHP', kind: 'technology', pattern: /\bphp\b/i },
  { canonical: 'SQL', kind: 'technology', pattern: /\bsql\b/i },
  { canonical: 'Swift', kind: 'technology', pattern: /\bswift\b/i },
  { canonical: 'Kotlin', kind: 'technology', pattern: /\bkotlin\b/i },
  // Frontend
  { canonical: 'React', kind: 'technology', pattern: /\breact(\.js)?\b/i },
  { canonical: 'Next.js', kind: 'technology', pattern: /\bnext(\.js)?\b/i },
  { canonical: 'Vue.js', kind: 'technology', pattern: /\bvue(\.js)?\b/i },
  { canonical: 'Angular', kind: 'technology', pattern: /\bangular\b/i },
  { canonical: 'Tailwind CSS', kind: 'technology', pattern: /\btailwind\b/i },
  // Backend / frameworks
  { canonical: 'Node.js', kind: 'technology', pattern: /\bnode(\.js)?\b/i },
  { canonical: 'Express', kind: 'technology', pattern: /\bexpress(\.js)?\b/i },
  { canonical: 'Fastify', kind: 'technology', pattern: /\bfastify\b/i },
  { canonical: 'Django', kind: 'technology', pattern: /\bdjango\b/i },
  { canonical: 'Flask', kind: 'technology', pattern: /\bflask\b/i },
  { canonical: 'FastAPI', kind: 'technology', pattern: /\bfastapi\b/i },
  { canonical: 'Spring Boot', kind: 'technology', pattern: /\bspring( boot)?\b/i },
  { canonical: 'NestJS', kind: 'technology', pattern: /\bnestjs\b|\bnest\.js\b/i },
  { canonical: 'Ruby on Rails', kind: 'technology', pattern: /\brails\b/i },
  // Data / infra
  { canonical: 'PostgreSQL', kind: 'technology', pattern: /\bpostgres(ql)?\b/i },
  { canonical: 'MySQL', kind: 'technology', pattern: /\bmysql\b/i },
  { canonical: 'MongoDB', kind: 'technology', pattern: /\bmongo(db)?\b/i },
  { canonical: 'Redis', kind: 'technology', pattern: /\bredis\b/i },
  { canonical: 'SQLite', kind: 'technology', pattern: /\bsqlite\b/i },
  { canonical: 'Docker', kind: 'technology', pattern: /\bdocker\b/i },
  { canonical: 'Kubernetes', kind: 'technology', pattern: /\bkubernetes\b|\bk8s\b/i },
  { canonical: 'AWS', kind: 'technology', pattern: /\baws\b|amazon web services/i },
  { canonical: 'Google Cloud', kind: 'technology', pattern: /\bgcp\b|google cloud/i },
  { canonical: 'Azure', kind: 'technology', pattern: /\bazure\b/i },
  { canonical: 'GraphQL', kind: 'technology', pattern: /\bgraphql\b/i },
  { canonical: 'REST', kind: 'technology', pattern: /\brest(ful)?\b/i },
  { canonical: 'Kafka', kind: 'technology', pattern: /\bkafka\b/i },
  { canonical: 'Git', kind: 'technology', pattern: /\bgit\b/i },
  // Mobile
  { canonical: 'React Native', kind: 'technology', pattern: /\breact native\b/i },
  { canonical: 'Flutter', kind: 'technology', pattern: /\bflutter\b/i },
  // Data / ML
  { canonical: 'Machine Learning', kind: 'technology', pattern: /\bmachine learning\b|\bml\b/i },
  { canonical: 'PyTorch', kind: 'technology', pattern: /\bpytorch\b/i },
  { canonical: 'TensorFlow', kind: 'technology', pattern: /\btensorflow\b/i },
  { canonical: 'Pandas', kind: 'technology', pattern: /\bpandas\b/i },
  // Skill-style terms
  { canonical: 'System Design', kind: 'skill', pattern: /\bsystem design\b/i },
  { canonical: 'Distributed Systems', kind: 'skill', pattern: /\bdistributed systems?\b/i },
  { canonical: 'Microservices', kind: 'skill', pattern: /\bmicroservices?\b/i },
  { canonical: 'API Design', kind: 'skill', pattern: /\bapi design\b/i },
  { canonical: 'CI/CD', kind: 'skill', pattern: /\bci\/cd\b/i },
  { canonical: 'Agile', kind: 'skill', pattern: /\bagile\b|\bscrum\b/i },
  { canonical: 'Testing', kind: 'skill', pattern: /\bunit testing\b|\btesting\b|\bvitest\b|\bjest\b/i },
  { canonical: 'Data Structures', kind: 'skill', pattern: /\bdata structures?\b/i },
  { canonical: 'Algorithms', kind: 'skill', pattern: /\balgorithms?\b/i },
  { canonical: 'Leadership', kind: 'skill', pattern: /\bleadership\b|\bteam lead\b/i },
];

/** Maps raw heading text to a canonical semantic section key. */
const CANONICAL_SECTIONS: Record<string, string> = {
  experience: 'experience',
  'work experience': 'experience',
  'professional experience': 'experience',
  'employment history': 'experience',
  'career history': 'experience',
  education: 'education',
  'educational background': 'education',
  skills: 'skills',
  'technical skills': 'skills',
  'core competencies': 'skills',
  competencies: 'skills',
  technologies: 'technologies',
  'tech stack': 'technologies',
  'technical proficiency': 'technologies',
  tools: 'technologies',
  projects: 'projects',
  'personal projects': 'projects',
  'notable projects': 'projects',
  'selected projects': 'projects',
  interests: 'interests',
  hobbies: 'interests',
  summary: 'summary',
  'professional summary': 'summary',
  objective: 'summary',
  profile: 'summary',
  about: 'summary',
  certifications: 'certifications',
  certificates: 'certifications',
  licenses: 'certifications',
  achievements: 'achievements',
  awards: 'achievements',
  honors: 'achievements',
  contact: '_preamble',
};

const SECTION_HEADINGS = Object.keys(CANONICAL_SECTIONS);

function normalizeHeadingText(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/^[\s•\-\*·]+/, '')
    .replace(/[:\-—–]+$/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Returns the canonical section key if the line is a section heading. */
function isHeading(line: string): string | null {
  const normalized = normalizeHeadingText(line);
  if (!normalized || normalized.length > 40) return null;
  const canonical = CANONICAL_SECTIONS[normalized];
  if (canonical) return canonical;
  // ALL-CAPS headings that only differ by a trailing qualifier handled above;
  // unknown headings are treated as content, never guessed.
  return null;
}

/** Returns section bodies keyed by heading; preamble goes under '_preamble'. */
function splitSections(text: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current = '_preamble';
  sections.set(current, []);
  for (const rawLine of text.split(/\r?\n/)) {
    const heading = isHeading(rawLine);
    if (heading) {
      current = heading;
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    sections.get(current)?.push(rawLine);
  }
  return sections;
}

function cleanLines(lines: string[]): string {
  return lines
    .map((l) => l.replace(/^[\s•\-\*·]+/, '').trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

function sectionText(sections: Map<string, string[]>, names: string[]): string {
  for (const name of names) {
    const lines = sections.get(name);
    if (lines) {
      const text = cleanLines(lines);
      if (text) return text;
    }
  }
  return '';
}

function splitList(text: string): string[] {
  return text
    .split(/[,•\n;|]/)
    .map((s) => s.replace(/^[\s\-\*·]+/, '').trim())
    .filter((s) => s.length >= 2 && s.length <= 40 && !/https?:\/\//i.test(s));
}

// ---- Semantic entry parsers -------------------------------------------------

const DATE_RANGE_RE =
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)?\s*(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)?\s*(?:(?:19|20)\d{2}|present|current|ongoing)\b/i;

function cleanEntryLine(line: string): string {
  return line.replace(/^[\s•\-\*·]+/, '').replace(/^\d+[.)]\s*/, '').trim();
}

/** Splits section lines into blank-line-separated blocks of cleaned lines. */
function splitBlocks(lines: string[]): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const raw of lines) {
    const line = cleanEntryLine(raw);
    if (!line) {
      if (current.length > 0) blocks.push(current);
      current = [];
      continue;
    }
    current.push(line);
  }
  if (current.length > 0) blocks.push(current);
  return blocks;
}

function extractDates(text: string): { dates: string | null; rest: string } {
  const match = text.match(DATE_RANGE_RE);
  if (!match?.[0]) return { dates: null, rest: text };
  const rest = text
    .replace(match[0], ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+[-–—|,:]\s*$/, '')
    .replace(/^\s*[-–—|,:]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { dates: match[0].replace(/\s+/g, ' '), rest };
}

function splitHeaderParts(text: string): string[] {
  const bySeparator = text.split(/\s+[-—–]\s+|\s*\|\s*|\s+at\s+|\s*@\s+/).map((s) => s.trim()).filter(Boolean);
  if (bySeparator.length > 1) return bySeparator;
  const byComma = text.split(/,\s+/).map((s) => s.trim()).filter(Boolean);
  return byComma.length > 1 && byComma.every((p) => p.length <= 45) ? byComma : bySeparator;
}

/** Parses a "Role — Org | Dates" style header line into structured parts. */
function parseHeaderLine(line: string, roleHint: RegExp): { role: string | null; organization: string | null; dates: string | null } {
  const { dates, rest } = extractDates(line);
  const parts = splitHeaderParts(rest);
  let role: string | null = null;
  let organization: string | null = null;
  for (const part of parts) {
    if (!role && roleHint.test(part)) role = part;
    else if (!organization) organization = part;
    else if (!role) role = part;
  }
  if (!role && !organization && parts[0]) organization = parts[0];
  return { role, organization, dates };
}

function isEmploymentHeader(line: string, roleHint: RegExp): boolean {
  if (DATE_RANGE_RE.test(line)) return true;
  if (line.length <= 90 && /\s[-—–]\s|\s\|\s|\s+at\s+/.test(line) && roleHint.test(line)) return true;
  return false;
}

export function parseEmploymentEntries(lines: string[], roleHint: RegExp): EmploymentEntry[] {
  const entries: EmploymentEntry[] = [];
  for (const block of splitBlocks(lines)) {
    let current: EmploymentEntry | null = null;
    const flush = () => {
      if (current) {
        if (current.description) current.description = current.description.replace(/\s+/g, ' ').trim() || null;
        entries.push(current);
      }
      current = null;
    };
    block.forEach((line, index) => {
      const looksLikeHeader =
        isEmploymentHeader(line, roleHint) ||
        (index === 0 && block.length > 1 && line.length <= 70 && line.split(/\s+/).length <= 8);
      if (looksLikeHeader && (current === null || current.description || index > 0)) {
        flush();
        const parsed = parseHeaderLine(line, roleHint);
        current = { ...parsed, description: null };
      } else if (current) {
        current.description = current.description ? `${current.description} ${line}` : line;
      } else {
        current = { role: null, organization: null, dates: null, description: line };
      }
    });
    flush();
  }
  return entries.filter((e) => e.role || e.organization || e.description);
}

export function parseProjectEntries(lines: string[], techFinder: (text: string) => string[]): ProjectEntry[] {
  const entries: ProjectEntry[] = [];
  for (const block of splitBlocks(lines)) {
    const first = block[0] as string;
    let name: string | null = first;
    let descriptionLines = block.slice(1);
    const colonIndex = first.indexOf(': ');
    if (colonIndex > 0 && colonIndex <= 60) {
      name = first.slice(0, colonIndex).trim();
      descriptionLines = [first.slice(colonIndex + 2).trim(), ...descriptionLines].filter(Boolean);
    } else if (/\s[-—–]\s/.test(first) && first.length <= 90) {
      const parts = splitHeaderParts(first);
      if (parts.length > 1) {
        name = parts[0] as string;
        descriptionLines = [[parts[1] as string, ...parts.slice(2)].join(' — '), ...descriptionLines].filter(Boolean);
      }
    }
    const description = descriptionLines.length > 0 ? descriptionLines.join(' ') : null;
    entries.push({
      name: name && name.length <= 120 ? name : first.slice(0, 120),
      description,
      technologies: techFinder(`${name ?? ''} ${description ?? ''}`),
    });
  }
  return entries.filter((e) => e.name || e.description);
}

const DEGREE_RE =
  /\b(ph\.?d\.?|m\.?tech\.?|b\.?tech\.?|m\.?e\.?|b\.?e\.?|m\.?s\.?|b\.?s\.?|mba|bca|mca|bachelor(?:'s)?(?:\s+of\s+[a-z ]+?)?|master(?:'s)?(?:\s+of\s+[a-z ]+?)?)\b/i;
const INSTITUTION_RE = /\b(university|institute|college|school|academy|polytechnic)\b/i;
const CGPA_RE = /\b(cgpa|gpa)\s*[:\-]?\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)/i;

function parseEducationGroup(lines: string[]): EducationEntry {
  const joined = lines.join(' | ');
  const cgpaMatch = joined.match(CGPA_RE);
  const cgpa = cgpaMatch ? `${cgpaMatch[1]?.toUpperCase()}: ${cgpaMatch[2]}` : null;
  const { dates: rangeDates } = extractDates(joined);
  let dates = rangeDates;
  if (!dates) {
    const yearMatch = joined.match(/\b(?:19|20)\d{2}\b/);
    dates = yearMatch?.[0] ?? null;
  }

  const segments = joined
    .split(/[,|]/)
    .map((s) => s.replace(DATE_RANGE_RE, ' ').replace(CGPA_RE, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  let degree: string | null = null;
  let specialization: string | null = null;
  let institution: string | null = null;
  for (const segment of segments) {
    if (!institution && INSTITUTION_RE.test(segment)) {
      institution = segment;
      continue;
    }
    if (!degree && DEGREE_RE.test(segment)) {
      degree = segment;
      const inMatch = segment.match(/\b(?:in|of)\s+(.+)$/i);
      if (inMatch?.[1] && !INSTITUTION_RE.test(inMatch[1])) specialization = inMatch[1].trim();
      continue;
    }
    if (degree && !specialization && segment.length <= 50 && !INSTITUTION_RE.test(segment)) {
      specialization = segment;
    }
  }
  if (!institution) {
    const guess = segments.find((s) => !DEGREE_RE.test(s) && !CGPA_RE.test(s));
    if (guess && guess.length >= 3) institution = guess;
  }
  return { institution, degree, specialization, dates, cgpa };
}

export function parseEducationEntries(lines: string[]): EducationEntry[] {
  const groups: string[][] = [];
  for (const block of splitBlocks(lines)) {
    let current: string[] = [];
    const flushBlock = () => {
      if (current.length > 0) groups.push(current);
      current = [];
    };
    for (const line of block) {
      const entryLike = DEGREE_RE.test(line) || INSTITUTION_RE.test(line);
      if (entryLike && current.length > 0) {
        const parsed = parseEducationGroup(current);
        if (parsed.degree && parsed.institution) flushBlock();
      }
      current.push(line);
    }
    flushBlock();
  }
  return groups.map(parseEducationGroup).filter((e) => e.institution || e.degree || e.dates || e.cgpa);
}

export function formatEducationEntry(entry: EducationEntry): string {
  const parts: string[] = [];
  if (entry.degree) parts.push(entry.specialization && !entry.degree.toLowerCase().includes(entry.specialization.toLowerCase()) ? `${entry.degree} in ${entry.specialization}` : entry.degree);
  else if (entry.specialization) parts.push(entry.specialization);
  if (entry.institution) parts.push(entry.institution);
  if (entry.dates) parts.push(`(${entry.dates})`);
  if (entry.cgpa) parts.push(entry.cgpa);
  return parts.join(', ');
}

const CERTIFICATION_RE = /\b(certified|certification|certificate)\b/i;
const ACHIEVEMENT_RE = /\b(winner|won|award|medal|champion|finalist|honou?red|ranked\s+\d+|rank\s+\d+)\b/i;

function dedupeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, '');
}

const INDIAN_PLACES = [
  'bangalore', 'bengaluru', 'mumbai', 'delhi', 'new delhi', 'hyderabad', 'chennai', 'pune',
  'kolkata', 'ahmedabad', 'jaipur', 'kochi', 'kozhikode', 'indore', 'lucknow', 'gurugram',
  'gurgaon', 'noida', 'mysore', 'mysuru', 'nagpur', 'surat', 'vadodara', 'visakhapatnam',
  'thiruvananthapuram', 'chandigarh', 'remote', 'india',
];

const EDUCATION_HINT =
  /\b(university|college|institute|b\.?tech|b\.?e\.|m\.?tech|m\.?e\.|b\.?sc|m\.?sc|bachelor|master|degree|ph\.?d|mba|bca|mca|engineering)\b/i;

const ROLE_HINT =
  /\b(senior|software|frontend|backend|full[\s-]?stack|data|machine learning|ml|devops|mobile|android|ios|web|platform|product|staff|principal|lead|engineer|developer|scientist|architect|intern)\b/i;

const NON_NAME_HEADINGS = new Set([
  ...SECTION_HEADINGS,
  'resume',
  'curriculum vitae',
  'cv',
  'contact',
  'links',
  'portfolio',
]);

export function parseResumeText(rawText: string): ResumeExtraction {
  const warnings: string[] = [];
  const text = rawText.replace(/\u0000/g, ' ');
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const confidence: Record<string, Confidence> = {};
  const extraction_status: Record<string, ExtractionStatus> = {};
  const mark = (field: string, found: boolean, conf: Confidence = 'medium') => {
    extraction_status[field] = found ? 'extracted' : 'not_found';
    confidence[field] = found ? conf : 'low';
  };

  if (!text.trim()) {
    warnings.push('Resume text was empty; no fields could be extracted.');
    const emptyFields: Record<string, ExtractedFieldMeta> = {};
    for (const f of [
      'name', 'email', 'location', 'current_role', 'professional_summary', 'employment_history',
      'projects', 'education', 'skills', 'technologies', 'certifications', 'achievements',
      'experience_summary', 'interests',
    ]) {
      mark(f, false);
      emptyFields[f] = {
        confidence: 'low', status: 'not_found', source_section: null, evidence: null, requires_confirmation: true,
      };
    }
    return {
      name: null, email: null, location: null, current_role: null,
      professional_summary: null, employment_history: [], projects: [],
      education: null, education_details: [], skills: [], technologies: [],
      certifications: [], achievements: [], experience_summary: null, interests: [],
      confidence, extraction_status, fields: emptyFields, conflicts: [], warnings,
    };
  }

  const sections = splitSections(text);
  const conflicts: ExtractionConflict[] = [];
  const fieldMeta = (overrides: Partial<ExtractedFieldMeta>): ExtractedFieldMeta => ({
    confidence: 'low',
    status: 'not_found',
    source_section: null,
    evidence: null,
    requires_confirmation: true,
    ...overrides,
  });
  const fields: Record<string, ExtractedFieldMeta> = {};
  const setField = (field: string, meta: ExtractedFieldMeta) => {
    fields[field] = meta;
    extraction_status[field] = meta.status;
    confidence[field] = meta.confidence;
  };
  const sectionLines = (names: string[]): string[] => {
    for (const name of names) {
      const section = sections.get(name);
      if (section && cleanLines(section)) return section;
    }
    return [];
  };
  const evidenceOf = (sectionLinesArr: string[], fieldLines?: string[]): string | null => {
    const source = (fieldLines ?? sectionLinesArr).map((l) => cleanEntryLine(l)).filter(Boolean);
    return source.length > 0 ? source.slice(0, 2).join(' | ').slice(0, 180) : null;
  };

  // ---- Email (high confidence; conflicts surfaced, never silently merged) --
  const allEmails = [...new Set(text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])];
  const email = allEmails[0] ?? null;
  if (allEmails.length > 1) {
    conflicts.push({
      field: 'email',
      values: allEmails,
      message: `Multiple email addresses found (${allEmails.join(', ')}). The first is suggested; confirm which is current.`,
    });
  }
  mark('email', Boolean(email), 'high');
  setField('email', fieldMeta({
    confidence: email ? 'high' : 'low',
    status: email ? 'extracted' : 'not_found',
    source_section: '_preamble',
    evidence: email,
    requires_confirmation: allEmails.length > 1,
  }));

  // ---- Location (identity, labeled or known-place line in the preamble)----
  let location: string | null = null;
  let locationSection: string | null = null;
  const locationLabel = text.match(/\b(?:location|based in|address)\s*[:\-]\s*(.+)$/im);
  if (locationLabel?.[1]) {
    location = locationLabel[1].trim().slice(0, 80);
    locationSection = '_preamble';
  } else {
    for (const line of lines.slice(0, 12)) {
      const cleaned = cleanEntryLine(line)
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
        .replace(/https?:\/\/\S+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned || cleaned.length > 80) continue;
      const lower = cleaned.toLowerCase();
      const placeHit = INDIAN_PLACES.find((place) => new RegExp(`\\b${place}\\b`).test(lower));
      if (placeHit) {
        const segment = cleaned.split(/[|•·]/).map((s) => s.trim()).find((s) => s.toLowerCase().includes(placeHit));
        location = segment ?? cleaned;
        locationSection = '_preamble';
        break;
      }
    }
  }
  setField('location', fieldMeta({
    confidence: location ? (locationLabel ? 'high' : 'low') : 'low',
    status: location ? 'extracted' : 'not_found',
    source_section: locationSection,
    evidence: location,
    requires_confirmation: true,
  }));
  mark('location', Boolean(location), locationLabel ? 'high' : 'low');

  // ---- Name -----------------------------------------------------------------
  let name: string | null = null;
  let nameConfidence: Confidence = 'low';
  const labelled = text.match(/^\s*(?:name|full name)\s*[:\-]\s*(.+)$/im);
  if (labelled?.[1]) {
    name = labelled[1].trim();
    nameConfidence = 'high';
  } else {
    for (const line of lines.slice(0, 15)) {
      if (!line || line.length > 50) continue;
      const lower = line.toLowerCase().replace(/[:\-]+$/, '');
      if (NON_NAME_HEADINGS.has(lower)) continue;
      if (/@/.test(line) || /https?:\/\//i.test(line) || /\d{3,}[\s-]/.test(line)) continue;
      const words = line.replace(/[^A-Za-z .'-]/g, ' ').split(/\s+/).filter(Boolean);
      if (words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-Za-z][A-Za-z'.-]*$/.test(w))) {
        name = words.join(' ');
        nameConfidence = 'medium';
        break;
      }
    }
    if (name) {
      warnings.push('Name was heuristically detected from the top of the resume; verify it before saving.');
    }
  }
  mark('name', Boolean(name), nameConfidence);
  setField('name', fieldMeta({
    confidence: nameConfidence,
    status: name ? 'extracted' : 'not_found',
    source_section: '_preamble',
    evidence: name,
    requires_confirmation: nameConfidence !== 'high',
  }));

  // ---- Current role -----------------------------------------------------------
  let currentRole: string | null = null;
  let roleConfidence: Confidence = 'low';
  const roleLabel = text.match(/(?:current role|title|designation|role)\s*[:\-]\s*(.+)$/im);
  if (roleLabel?.[1]) {
    currentRole = roleLabel[1].trim().slice(0, 120);
    roleConfidence = 'high';
  } else {
    for (const line of lines.slice(0, 8)) {
      // Header lines often combine role, email and links, e.g.
      // "Senior Engineer | name@example.com" — strip contact details first.
      const cleaned = line
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
        .replace(/https?:\/\/\S+/gi, ' ')
        .trim();
      if (!cleaned || cleaned.length > 90) continue;
      const segments = cleaned.split(/[|•·]/).map((s) => s.trim()).filter(Boolean);
      const roleSegment = segments.find((s) => s.length <= 70 && ROLE_HINT.test(s)) ??
        (ROLE_HINT.test(cleaned) && cleaned.length <= 70 ? cleaned : null);
      if (roleSegment) {
        currentRole = roleSegment;
        roleConfidence = 'medium';
        break;
      }
    }
  }
  mark('current_role', Boolean(currentRole), roleConfidence);

  // ---- Education (structured entries; legacy text synthesized per entry) ----------
  const educationLines = sectionLines(['education']);
  let educationDetails = educationLines.length > 0 ? parseEducationEntries(educationLines) : [];
  if (educationDetails.length === 0) {
    const hintLines = lines.filter((l) => l.length <= 160 && EDUCATION_HINT.test(l));
    if (hintLines.length > 0) educationDetails = parseEducationEntries(hintLines);
  }
  const education = educationDetails.length > 0
    ? educationDetails.map(formatEducationEntry).filter(Boolean).join('\n')
    : '';
  const eduConfidence: Confidence = educationLines.length > 0 ? 'medium' : 'low';
  mark('education', Boolean(education), eduConfidence);
  setField('education', fieldMeta({
    confidence: eduConfidence,
    status: education ? 'extracted' : 'not_found',
    source_section: educationLines.length > 0 ? 'education' : null,
    evidence: evidenceOf(educationLines, educationDetails[0] ? [formatEducationEntry(educationDetails[0])] : undefined),
    requires_confirmation: true,
  }));
  const cgpas = [...new Set(educationDetails.map((e) => e.cgpa).filter((c): c is string => Boolean(c)))];
  if (cgpas.length > 1) {
    conflicts.push({
      field: 'education',
      values: cgpas,
      message: `Multiple different CGPA/GPA values found (${cgpas.join(', ')}). Confirm the current one per degree.`,
    });
  }

  // ---- Professional summary (distinct from employment history) ---------------------
  const summaryLines = sectionLines(['summary']);
  const professionalSummary = summaryLines.length > 0
    ? cleanLines(summaryLines).replace(/\s+/g, ' ').trim()
    : '';
  mark('professional_summary', Boolean(professionalSummary), summaryLines.length > 0 ? 'high' : 'low');
  setField('professional_summary', fieldMeta({
    confidence: professionalSummary ? 'high' : 'low',
    status: professionalSummary ? 'extracted' : 'not_found',
    source_section: professionalSummary ? 'summary' : null,
    evidence: evidenceOf(summaryLines),
    requires_confirmation: !professionalSummary,
  }));

  // ---- Employment history (individual positions, not the summary) ------------------
  const experienceLines = sectionLines(['experience']);
  const employmentHistory = experienceLines.length > 0 ? parseEmploymentEntries(experienceLines, ROLE_HINT) : [];
  // Legacy mirror: experience_summary holds the professional summary so old
  // profiles/consumers keep working; employment stays in its own field.
  const experience = professionalSummary;
  mark('experience_summary', Boolean(experience), professionalSummary ? 'high' : 'low');
  mark('employment_history', employmentHistory.length > 0, employmentHistory.length > 0 ? 'medium' : 'low');
  setField('employment_history', fieldMeta({
    confidence: employmentHistory.length > 0 ? 'medium' : 'low',
    status: employmentHistory.length > 0 ? 'extracted' : 'not_found',
    source_section: employmentHistory.length > 0 ? 'experience' : null,
    evidence: evidenceOf(experienceLines),
    requires_confirmation: true,
  }));

  // Role conflict: header role vs. most recent employment entry role.
  // Near-synonyms (one title's tokens contained in the other) are not conflicts.
  const latestJobRole = employmentHistory.find((e) => e.role)?.role ?? null;
  const titleTokens = (t: string): Set<string> => new Set(dedupeKey(t).split(/\s+/).filter(Boolean));
  const titlesSimilar = (a: string, b: string): boolean => {
    const ta = titleTokens(a);
    const tb = titleTokens(b);
    if (ta.size === 0 || tb.size === 0) return false;
    const smaller = ta.size <= tb.size ? ta : tb;
    const larger = ta.size <= tb.size ? tb : ta;
    if ([...smaller].every((token) => larger.has(token))) return true;
    const intersection = [...ta].filter((token) => tb.has(token)).length;
    const union = new Set([...ta, ...tb]).size;
    return union > 0 && intersection / union >= 0.5;
  };
  if (currentRole && latestJobRole && !titlesSimilar(currentRole, latestJobRole)) {
    conflicts.push({
      field: 'current_role',
      values: [currentRole, latestJobRole],
      message: `Header title "${currentRole}" differs from the most recent employment role "${latestJobRole}". Confirm the current role.`,
    });
  }
  if (!currentRole && latestJobRole) {
    currentRole = latestJobRole;
    mark('current_role', true, 'medium');
  }
  setField('current_role', fieldMeta({
    confidence: currentRole ? (conflicts.some((c) => c.field === 'current_role') ? 'low' : 'medium') : 'low',
    status: currentRole ? 'extracted' : 'not_found',
    source_section: experienceLines.length > 0 && employmentHistory.length > 0 ? 'experience' : '_preamble',
    evidence: currentRole,
    requires_confirmation: true,
  }));

  // ---- Projects ----------------------------------------------------------------------
  const findTechnologies = (textToScan: string): string[] => {
    const found = new Set<string>();
    for (const known of KNOWN_TERMS) {
      if (known.kind === 'technology' && known.pattern.test(textToScan)) found.add(known.canonical);
    }
    return [...found].sort();
  };
  const projectLines = sectionLines(['projects']);
  const projects = projectLines.length > 0 ? parseProjectEntries(projectLines, findTechnologies) : [];
  mark('projects', projects.length > 0, projects.length > 0 ? 'medium' : 'low');
  setField('projects', fieldMeta({
    confidence: projects.length > 0 ? 'medium' : 'low',
    status: projects.length > 0 ? 'extracted' : 'not_found',
    source_section: projects.length > 0 ? 'projects' : null,
    evidence: evidenceOf(projectLines),
    requires_confirmation: true,
  }));

  // ---- Certifications & achievements (never folded into skills) ----------------------
  const certLines = sectionLines(['certifications']);
  const achievementLines = sectionLines(['achievements']);
  const certifications: string[] = [];
  for (const block of splitBlocks(certLines)) {
    const text = block.join(' ').trim();
    if (text) certifications.push(text);
  }
  const achievements: string[] = [];
  for (const block of splitBlocks(achievementLines)) {
    const text = block.join(' ').trim();
    if (text) achievements.push(text);
  }
  mark('certifications', certifications.length > 0, certifications.length > 0 ? 'medium' : 'low');
  mark('achievements', achievements.length > 0, achievements.length > 0 ? 'medium' : 'low');
  setField('certifications', fieldMeta({
    confidence: certifications.length > 0 ? 'medium' : 'low',
    status: certifications.length > 0 ? 'extracted' : 'not_found',
    source_section: certifications.length > 0 ? 'certifications' : null,
    evidence: evidenceOf(certLines),
    requires_confirmation: certifications.length > 0,
  }));
  setField('achievements', fieldMeta({
    confidence: achievements.length > 0 ? 'medium' : 'low',
    status: achievements.length > 0 ? 'extracted' : 'not_found',
    source_section: achievements.length > 0 ? 'achievements' : null,
    evidence: evidenceOf(achievementLines),
    requires_confirmation: achievements.length > 0,
  }));

  // ---- Skills & technologies -------------------------------------------------------
  // Section-scoped classification: items listed under Skills/Technologies are
  // classified item-by-item (known technologies vs. other skills); items that
  // are clearly certifications or achievements are diverted to those fields.
  // The known-terms dictionary then scans only evidence-bearing sections
  // (summary, experience, projects, skills, technologies) — never education,
  // certifications or achievements — and everything is canonicalized, so
  // "node", "Node.js" and "NODEJS" collapse to a single "Node.js".
  const skillsLines = sectionLines(['skills']);
  const technologiesLines = sectionLines(['technologies']);
  const sectionSkillText = [...skillsLines, ...technologiesLines].join('\n');
  const sectionItems = splitList(sectionSkillText);

  const techByKey = new Map<string, string>();
  const skillByKey = new Map<string, string>();
  const addTechnology = (value: string) => techByKey.set(dedupeKey(value), value);
  const addSkill = (value: string) => {
    const key = dedupeKey(value);
    if (!key || techByKey.has(key)) return;
    if (!skillByKey.has(key)) skillByKey.set(key, value);
  };

  for (const rawItem of sectionItems) {
    const item = rawItem.replace(/:/, '').trim();
    if (!item || item.length < 2 || item.length > 60) continue;
    if (CANONICAL_SECTIONS[normalizeHeadingText(item)]) continue; // a heading, not a skill
    if (CERTIFICATION_RE.test(item)) {
      if (!certifications.some((c) => dedupeKey(c) === dedupeKey(item))) certifications.push(item);
      continue;
    }
    if (ACHIEVEMENT_RE.test(item)) {
      if (!achievements.some((a) => dedupeKey(a) === dedupeKey(item))) achievements.push(item);
      continue;
    }
    const looseKey = (s: string): string => s.toLowerCase().replace(/[.\s-]+/g, '');
    const fuzzyKnown = KNOWN_TERMS.find((k) => looseKey(item) === looseKey(k.canonical));
    if (fuzzyKnown?.kind === 'technology') {
      addTechnology(fuzzyKnown.canonical);
      continue;
    }
    if (fuzzyKnown?.kind === 'skill') {
      addSkill(fuzzyKnown.canonical);
      continue;
    }
    const known = KNOWN_TERMS.find((k) => k.pattern.test(item) && dedupeKey(item).length <= dedupeKey(k.canonical).length + 12);
    if (known?.kind === 'technology') addTechnology(known.canonical);
    else if (known?.kind === 'skill') addSkill(known.canonical);
    else addSkill(item);
  }

  const scanText = [
    cleanLines(summaryLines),
    cleanLines(experienceLines),
    cleanLines(projectLines),
    cleanLines(skillsLines),
    cleanLines(technologiesLines),
  ].filter(Boolean).join('\n');
  for (const known of KNOWN_TERMS) {
    if (!known.pattern.test(scanText)) continue;
    if (known.kind === 'technology') addTechnology(known.canonical);
    else addSkill(known.canonical);
  }
  // Projects contribute their (already canonicalized) technologies too.
  for (const project of projects) for (const tech of project.technologies) addTechnology(tech);
  // A canonical technology never also appears as a free-form skill
  // (compared loosely so "NODEJS" cannot survive beside "Node.js").
  const looseOf = (s: string): string => s.toLowerCase().replace(/[.\s-]+/g, '');
  const techLoose = new Set([...techByKey.entries()].map(([key, value]) => looseOf(value)));
  for (const skillKey of [...skillByKey.keys()]) {
    const skillValue = skillByKey.get(skillKey) as string;
    if (techLoose.has(looseOf(skillValue)) || techByKey.has(skillKey)) skillByKey.delete(skillKey);
  }

  const technologies = [...techByKey.values()].sort();
  const skills = [...skillByKey.values()].sort();
  mark('technologies', technologies.length > 0, sectionSkillText ? 'high' : 'medium');
  mark('skills', skills.length > 0, sectionSkillText ? 'high' : 'medium');
  setField('skills', fieldMeta({
    confidence: skills.length > 0 ? (skillsLines.length > 0 ? 'high' : 'medium') : 'low',
    status: skills.length > 0 ? 'extracted' : 'not_found',
    source_section: skillsLines.length > 0 ? 'skills' : null,
    evidence: evidenceOf(skillsLines),
    requires_confirmation: skillsLines.length === 0 && skills.length > 0,
  }));
  setField('technologies', fieldMeta({
    confidence: technologies.length > 0 ? (sectionSkillText ? 'high' : 'medium') : 'low',
    status: technologies.length > 0 ? 'extracted' : 'not_found',
    source_section: technologiesLines.length > 0 ? 'technologies' : skillsLines.length > 0 ? 'skills' : null,
    evidence: evidenceOf(technologiesLines.length > 0 ? technologiesLines : skillsLines),
    requires_confirmation: sectionSkillText.length === 0 && technologies.length > 0,
  }));
  // Re-mark diverted certifications/achievements that arrived via the skills section.
  mark('certifications', certifications.length > 0, certifications.length > 0 ? 'medium' : 'low');
  mark('achievements', achievements.length > 0, achievements.length > 0 ? 'medium' : 'low');
  if (certifications.length > 0 && fields.certifications?.status !== 'extracted') {
    setField('certifications', fieldMeta({
      confidence: 'medium', status: 'extracted', source_section: 'skills',
      evidence: certifications[0] ?? null, requires_confirmation: true,
    }));
  }
  if (achievements.length > 0 && fields.achievements?.status !== 'extracted') {
    setField('achievements', fieldMeta({
      confidence: 'medium', status: 'extracted', source_section: 'skills',
      evidence: achievements[0] ?? null, requires_confirmation: true,
    }));
  }
  if (!sectionSkillText && (technologies.length > 0 || skills.length > 0)) {
    warnings.push('Skills/technologies were matched against a known-terms dictionary because no dedicated section was found; the list may be incomplete.');
  }

  // ---- Interests (explicitly stated only; never inferred) --------------------------
  const interestsLines = sectionLines(['interests']);
  const interests = splitList(cleanLines(interestsLines)).slice(0, 15);
  mark('interests', interests.length > 0, interestsLines.length > 0 ? 'high' : 'medium');
  setField('interests', fieldMeta({
    confidence: interests.length > 0 ? 'high' : 'low',
    status: interests.length > 0 ? 'extracted' : 'not_found',
    source_section: interests.length > 0 ? 'interests' : null,
    evidence: evidenceOf(interestsLines),
    requires_confirmation: false,
  }));

  if (!name) warnings.push('Could not detect a name in the resume text.');
  if (!currentRole) warnings.push('Could not detect a current role in the resume text.');
  if (conflicts.length > 0) {
    warnings.push(`${conflicts.length} conflicting value(s) need your confirmation before saving.`);
  }

  return {
    name,
    email,
    location,
    current_role: currentRole,
    professional_summary: professionalSummary || null,
    employment_history: employmentHistory,
    projects,
    education: education || null,
    education_details: educationDetails,
    skills,
    technologies,
    certifications,
    achievements,
    experience_summary: experience || null,
    interests,
    confidence,
    extraction_status,
    fields,
    conflicts,
    warnings,
  };
}

/** Extracts plain text from a PDF buffer using pdfjs-dist (pure JS). */
export async function extractPdfText(buffer: Buffer): Promise<string> {
  // Dynamic import keeps the (large) pdfjs module out of the fast import path
  // for routes that never handle uploads.
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as {
    getDocument: (params: { data: Uint8Array; standardFontDataUrl?: string }) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{
          getTextContent: () => Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>;
        }>;
      }>;
    };
  };
  const standardFontDataUrl = new URL(
    '../../node_modules/pdfjs-dist/standard_fonts/',
    import.meta.url,
  ).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), standardFontDataUrl }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let pageText = '';
    for (const item of content.items) {
      if (typeof item.str === 'string') {
        pageText += item.str;
        pageText += item.hasEOL ? '\n' : ' ';
      }
    }
    pages.push(pageText);
  }
  return pages.join('\n');
}
