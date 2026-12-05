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

export interface ResumeExtraction {
  name: string | null;
  email: string | null;
  current_role: string | null;
  education: string | null;
  experience_summary: string | null;
  skills: string[];
  technologies: string[];
  interests: string[];
  confidence: Record<string, Confidence>;
  extraction_status: Record<string, ExtractionStatus>;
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

const SECTION_HEADINGS = [
  'experience',
  'work experience',
  'professional experience',
  'employment history',
  'education',
  'skills',
  'technical skills',
  'technologies',
  'tech stack',
  'projects',
  'interests',
  'hobbies',
  'summary',
  'objective',
  'certifications',
  'achievements',
  'contact',
];

function isHeading(line: string): string | null {
  const normalized = line.trim().toLowerCase().replace(/[:\-]+$/, '');
  if (SECTION_HEADINGS.includes(normalized)) return normalized;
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
    for (const f of ['name', 'email', 'current_role', 'education', 'experience_summary', 'skills', 'technologies', 'interests']) {
      mark(f, false);
    }
    return {
      name: null, email: null, current_role: null, education: null,
      experience_summary: null, skills: [], technologies: [], interests: [],
      confidence, extraction_status, warnings,
    };
  }

  const sections = splitSections(text);

  // ---- Email (high confidence) --------------------------------------------
  const emailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const email = emailMatch ? emailMatch[0] : null;
  mark('email', Boolean(email), 'high');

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

  // ---- Education ---------------------------------------------------------------
  let education = sectionText(sections, ['education']);
  let eduConfidence: Confidence = 'medium';
  if (!education) {
    const hintLines = lines.filter((l) => l.length <= 160 && EDUCATION_HINT.test(l));
    if (hintLines.length > 0) {
      education = hintLines.slice(0, 4).join('\n');
      eduConfidence = 'medium';
    }
  }
  mark('education', Boolean(education), eduConfidence);
  if (!education) education = '';

  // ---- Experience ----------------------------------------------------------------
  let experience = sectionText(sections, ['work experience', 'professional experience', 'experience', 'employment history']);
  if (!experience) {
    const summary = sectionText(sections, ['summary', 'objective']);
    if (summary) experience = summary;
  }
  mark('experience_summary', Boolean(experience), experience ? 'medium' : 'low');
  if (!experience) experience = '';

  // ---- Skills & technologies -------------------------------------------------------
  const sectionSkillText = [
    sectionText(sections, ['skills', 'technical skills']),
    sectionText(sections, ['technologies', 'tech stack']),
  ].filter(Boolean).join('\n');
  const sectionItems = splitList(sectionSkillText);

  const techSet = new Set<string>();
  const skillSet = new Set<string>();
  for (const item of sectionItems) {
    const known = KNOWN_TERMS.find((k) => k.pattern.test(item));
    if (known?.kind === 'technology') techSet.add(known.canonical);
    else if (known?.kind === 'skill') skillSet.add(known.canonical);
    else if (item.length <= 30) skillSet.add(item);
  }
  for (const known of KNOWN_TERMS) {
    if (known.pattern.test(text)) {
      if (known.kind === 'technology') techSet.add(known.canonical);
      else skillSet.add(known.canonical);
    }
  }
  const technologies = [...techSet].sort();
  const skills = [...skillSet].filter((s) => !techSet.has(s)).sort();
  mark('technologies', technologies.length > 0, sectionSkillText ? 'high' : 'medium');
  mark('skills', skills.length > 0, sectionSkillText ? 'high' : 'medium');
  if (!sectionSkillText && (technologies.length > 0 || skills.length > 0)) {
    warnings.push('Skills/technologies were matched against a known-terms dictionary because no dedicated section was found; the list may be incomplete.');
  }

  // ---- Interests ---------------------------------------------------------------------
  const interestsText = sectionText(sections, ['interests', 'hobbies']);
  const interests = splitList(interestsText).slice(0, 15);
  mark('interests', interests.length > 0, 'medium');

  if (!name) warnings.push('Could not detect a name in the resume text.');
  if (!currentRole) warnings.push('Could not detect a current role in the resume text.');

  return {
    name,
    email,
    current_role: currentRole,
    education: education || null,
    experience_summary: experience || null,
    skills,
    technologies,
    interests,
    confidence,
    extraction_status,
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
