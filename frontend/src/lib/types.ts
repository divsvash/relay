export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface EmploymentRecord {
  role: string | null;
  organization: string | null;
  dates: string | null;
  description: string | null;
}

export interface ProjectRecord {
  name: string | null;
  description: string | null;
  technologies: string[];
}

export interface EducationRecord {
  institution: string | null;
  degree: string | null;
  specialization: string | null;
  dates: string | null;
  cgpa: string | null;
}

export interface CandidateProfile {
  id: string;
  name: string;
  email: string;
  current_role: string;
  education: string;
  experience_summary: string;
  skills: string[];
  technologies: string[];
  interests: string[];
  preferred_company_stages: string[];
  preferred_industries: string[];
  preferred_locations: string[];
  location: string | null;
  professional_summary: string;
  employment_history: EmploymentRecord[];
  projects: ProjectRecord[];
  education_details: EducationRecord[];
  certifications: string[];
  achievements: string[];
  resume_text: string;
  resume_filename: string | null;
  created_at: string;
  updated_at: string;
}

export type ProfileUpdate = Partial<
  Pick<
    CandidateProfile,
    | 'name' | 'email' | 'current_role' | 'education' | 'experience_summary'
    | 'location' | 'professional_summary' | 'employment_history' | 'projects'
    | 'education_details' | 'certifications' | 'achievements'
    | 'skills' | 'technologies' | 'interests' | 'preferred_company_stages'
    | 'preferred_industries' | 'preferred_locations' | 'resume_text' | 'resume_filename'
  >
>;

export interface ExtractedFieldMeta {
  confidence: 'high' | 'medium' | 'low';
  status: 'extracted' | 'not_found';
  source_section: string | null;
  evidence: string | null;
  requires_confirmation: boolean;
}

export interface ExtractionConflict {
  field: string;
  values: string[];
  message: string;
}

export interface ResumeExtraction {
  name: string | null;
  email: string | null;
  location: string | null;
  current_role: string | null;
  professional_summary: string | null;
  employment_history: EmploymentRecord[];
  projects: ProjectRecord[];
  education: string | null;
  education_details: EducationRecord[];
  skills: string[];
  technologies: string[];
  certifications: string[];
  achievements: string[];
  experience_summary: string | null;
  interests: string[];
  confidence: Record<string, 'high' | 'medium' | 'low'>;
  extraction_status: Record<string, 'extracted' | 'not_found'>;
  fields: Record<string, ExtractedFieldMeta>;
  conflicts: ExtractionConflict[];
  warnings: string[];
}

export interface ResumeUploadResult {
  profile: CandidateProfile;
  extraction: ResumeExtraction;
  resume_filename: string;
  note: string;
}

export interface Startup {
  id: string;
  name: string;
  slug: string;
  website: string | null;
  domain: string | null;
  description: string | null;
  industry: string | null;
  stage: string | null;
  headquarters: string | null;
  locations: string[];
  technologies: string[];
  hiring_signals: string[];
  size: string | null;
  founded_year: number | null;
  created_at: string;
  updated_at: string;
}

export type EmailStatus = 'unknown' | 'publicly_published' | 'pattern_inferred' | 'verified' | 'invalid';

export interface Founder {
  id: string;
  name: string;
  designation: string | null;
  bio: string | null;
  linkedin_url: string | null;
  email: string | null;
  email_status: EmailStatus;
  location: string | null;
  experience: string | null;
  education: string | null;
  skills: string[];
  primary_startup_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Source {
  id: string;
  url: string;
  title: string | null;
  publisher: string | null;
  source_type: string;
  accessed_at: string;
  created_at: string;
}

export interface EvidenceReference {
  kind: 'candidate' | 'founder' | 'startup' | 'source';
  id?: string | null;
  field: string;
  value: string;
  url?: string | null;
}

export interface DimensionResult {
  score: number | null;
  weight: number;
  available: boolean;
  summary: string;
  matched: string[];
  evidence: EvidenceReference[];
}

export type DimensionName =
  | 'technical_skill_overlap'
  | 'industry_domain_relevance'
  | 'experience_stage_fit'
  | 'founder_background_overlap'
  | 'location_preferences';

export interface MatchResult {
  id: string | null;
  computed_at: string | null;
  overall_score: number;
  coverage_percent: number;
  score_breakdown: {
    dimensions: Record<DimensionName, DimensionResult>;
    weights: Record<DimensionName, number>;
  };
  match_reasons: string[];
  weak_dimensions: DimensionName[];
  missing_dimensions: DimensionName[];
  evidence_references: EvidenceReference[];
}

export interface DiscoverItem {
  founder: Founder;
  startup: Startup | null;
  sources: Source[];
  match: MatchResult | null;
}

export interface FounderListItem {
  founder: Founder;
  startup: Startup | null;
}

export interface FounderDetail {
  founder: Founder;
  startup: Startup | null;
  sources: Source[];
  founder_sources: Source[];
  startup_sources: Source[];
  match: MatchResult | null;
}

export type DraftStatus = 'generated' | 'edited' | 'approved' | 'test_sent';

export interface EmailDraft {
  id: string;
  founder_id: string;
  startup_id: string | null;
  subject: string;
  body: string;
  personalization_evidence: EvidenceReference[];
  status: DraftStatus;
  created_at: string;
  updated_at: string;
}

export type OutreachStatus = 'contacted' | 'replied' | 'meeting_set' | 'completed';

export interface OutreachActivity {
  id: string;
  outreach_id: string;
  from_status: OutreachStatus | null;
  to_status: OutreachStatus;
  notes: string;
  created_at: string;
}

export interface Outreach {
  id: string;
  founder_id: string;
  startup_id: string | null;
  draft_id: string | null;
  status: OutreachStatus;
  contacted_at: string;
  last_activity_at: string;
  notes: string;
  created_at: string;
  updated_at: string;
  activity_history?: OutreachActivity[];
}

export type MeetingStatus = 'scheduled' | 'completed' | 'cancelled';

export interface Meeting {
  id: string;
  outreach_id: string;
  founder_id: string;
  title: string;
  scheduled_at: string;
  meeting_url: string | null;
  notes: string;
  status: MeetingStatus;
  created_at: string;
}

export interface DashboardActivity {
  type: 'outreach_activity' | 'draft' | 'meeting';
  id: string;
  outreach_id?: string;
  founder_id?: string;
  from_status: string | null;
  to_status: string;
  message: string;
  created_at: string;
}

export interface Dashboard {
  total_founders_discovered: number;
  total_startups: number;
  matches_available: number;
  match_threshold: number;
  drafts_generated: number;
  drafts_awaiting_review: number;
  outreach_by_status: Record<OutreachStatus, number>;
  upcoming_meetings: Meeting[];
  upcoming_meetings_count: number;
  recent_activity: DashboardActivity[];
}
