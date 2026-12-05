import { ArrowRight, Check, CheckCircle2, FileUp, Loader2, Plus, Trash2, UploadCloud } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfidenceMark, ErrorState, FieldLabel, Loading, PageHeader } from '../components/ui.js';
import { ApiError, describeError, getProfile, updateProfile, uploadResume } from '../lib/api.js';
import type {
  CandidateProfile,
  EducationRecord,
  EmploymentRecord,
  ExtractedFieldMeta,
  ProfileUpdate,
  ProjectRecord,
  ResumeExtraction,
} from '../lib/types.js';

interface FormEmployment { role: string; organization: string; dates: string; description: string }
interface FormProject { name: string; description: string; technologies: string }
interface FormEducation { institution: string; degree: string; specialization: string; dates: string; cgpa: string }

interface ProfileForm {
  name: string;
  email: string;
  current_role: string;
  location: string;
  professional_summary: string;
  education: string;
  skills: string;
  technologies: string;
  interests: string;
  preferred_company_stages: string;
  preferred_industries: string;
  preferred_locations: string;
  certifications: string;
  achievements: string;
  employment: FormEmployment[];
  projects: FormProject[];
  educationDetails: FormEducation[];
}

const EMPTY_FORM: ProfileForm = {
  name: '', email: '', current_role: '', location: '', professional_summary: '', education: '',
  skills: '', technologies: '', interests: '',
  preferred_company_stages: '', preferred_industries: '', preferred_locations: '',
  certifications: '', achievements: '',
  employment: [], projects: [], educationDetails: [],
};

const n2s = (v: string | null | undefined): string => v ?? '';

function profileToForm(profile: CandidateProfile): ProfileForm {
  return {
    name: profile.name,
    email: profile.email,
    current_role: profile.current_role,
    location: n2s(profile.location),
    professional_summary: n2s(profile.professional_summary) || n2s(profile.experience_summary),
    education: profile.education,
    skills: profile.skills.join(', '),
    technologies: profile.technologies.join(', '),
    interests: profile.interests.join(', '),
    preferred_company_stages: profile.preferred_company_stages.join(', '),
    preferred_industries: profile.preferred_industries.join(', '),
    preferred_locations: profile.preferred_locations.join(', '),
    certifications: (profile.certifications ?? []).join('\n'),
    achievements: (profile.achievements ?? []).join('\n'),
    employment: (profile.employment_history ?? []).map((e) => ({
      role: n2s(e.role), organization: n2s(e.organization), dates: n2s(e.dates), description: n2s(e.description),
    })),
    projects: (profile.projects ?? []).map((p) => ({
      name: n2s(p.name), description: n2s(p.description), technologies: (p.technologies ?? []).join(', '),
    })),
    educationDetails: (profile.education_details ?? []).map((e) => ({
      institution: n2s(e.institution), degree: n2s(e.degree), specialization: n2s(e.specialization),
      dates: n2s(e.dates), cgpa: n2s(e.cgpa),
    })),
  };
}

function listFromText(text: string): string[] {
  return text.split(',').map((p) => p.trim()).filter(Boolean);
}
function linesFromText(text: string): string[] {
  return text.split('\n').map((p) => p.trim()).filter(Boolean);
}
const s2n = (v: string): string | null => (v.trim() ? v.trim() : null);

function formToUpdate(form: ProfileForm): ProfileUpdate {
  const employment: EmploymentRecord[] = form.employment
    .filter((e) => e.role || e.organization || e.description)
    .map((e) => ({ role: s2n(e.role), organization: s2n(e.organization), dates: s2n(e.dates), description: s2n(e.description) }));
  const projects: ProjectRecord[] = form.projects
    .filter((p) => p.name || p.description)
    .map((p) => ({ name: s2n(p.name), description: s2n(p.description), technologies: listFromText(p.technologies) }));
  const educationDetails: EducationRecord[] = form.educationDetails
    .filter((e) => e.institution || e.degree)
    .map((e) => ({
      institution: s2n(e.institution), degree: s2n(e.degree), specialization: s2n(e.specialization),
      dates: s2n(e.dates), cgpa: s2n(e.cgpa),
    }));
  return {
    name: form.name.trim(),
    email: form.email.trim(),
    current_role: form.current_role.trim(),
    location: s2n(form.location),
    professional_summary: form.professional_summary,
    // Legacy mirror kept in sync for backward-compatible consumers.
    experience_summary: form.professional_summary,
    education: form.education,
    skills: listFromText(form.skills),
    technologies: listFromText(form.technologies),
    interests: listFromText(form.interests),
    preferred_company_stages: listFromText(form.preferred_company_stages),
    preferred_industries: listFromText(form.preferred_industries),
    preferred_locations: listFromText(form.preferred_locations),
    certifications: linesFromText(form.certifications),
    achievements: linesFromText(form.achievements),
    employment_history: employment,
    projects,
    education_details: educationDetails,
  };
}

const STEPS = ['Upload resume', 'Review extraction', 'Save profile', 'Discover founders'];

export function ProfilePage() {
  const [saved, setSaved] = useState<CandidateProfile | null>(null);
  const [noProfileYet, setNoProfileYet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [extraction, setExtraction] = useState<ResumeExtraction | null>(null);
  const [extractionApplied, setExtractionApplied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const profile = await getProfile();
      setSaved(profile);
      setForm(profileToForm(profile));
      setNoProfileYet(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setSaved(null);
        setNoProfileYet(true);
        setForm(EMPTY_FORM);
      } else {
        const described = describeError(err);
        setError(described.detail ? `${described.title} ${described.detail}` : described.title);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setField = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setFieldError(null);
    setSaveMessage(null);
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setFieldError('Please choose a PDF resume. Other formats cannot be parsed by the existing endpoint.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFieldError('That file is larger than the 10 MB limit.');
      return;
    }
    setUploading(true);
    setUploadPercent(0);
    setExtraction(null);
    setExtractionApplied(false);
    try {
      const hadProfile = saved !== null;
      const result = await uploadResume(file, setUploadPercent);
      setExtraction(result.extraction);
      setSaved(result.profile);
      setNoProfileYet(false);
      if (!hadProfile) setForm(profileToForm(result.profile));
      setSaveMessage(
        hadProfile
          ? 'Resume text stored. Review the extraction below — fields you already edited were left unchanged.'
          : 'Resume parsed. Review every group below, resolve anything flagged, then save.',
      );
    } catch (err) {
      const described = describeError(err);
      setFieldError(described.detail ? `${described.title} ${described.detail}` : described.title);
    } finally {
      setUploading(false);
      setUploadPercent(null);
    }
  }

  function applyExtraction() {
    if (!extraction) return;
    setForm((prev) => {
      const next: ProfileForm = {
        ...prev,
        name: extraction.name ?? prev.name,
        email: extraction.email ?? prev.email,
        location: extraction.location ?? prev.location,
        current_role: extraction.current_role ?? prev.current_role,
        professional_summary: extraction.professional_summary ?? prev.professional_summary,
        education: extraction.education ?? prev.education,
        skills: extraction.skills.length > 0 ? extraction.skills.join(', ') : prev.skills,
        technologies: extraction.technologies.length > 0 ? extraction.technologies.join(', ') : prev.technologies,
        interests: extraction.interests.length > 0 ? extraction.interests.join(', ') : prev.interests,
        certifications: extraction.certifications.length > 0 ? extraction.certifications.join('\n') : prev.certifications,
        achievements: extraction.achievements.length > 0 ? extraction.achievements.join('\n') : prev.achievements,
        employment: extraction.employment_history.length > 0
          ? extraction.employment_history.map((e) => ({ role: n2s(e.role), organization: n2s(e.organization), dates: n2s(e.dates), description: n2s(e.description) }))
          : prev.employment,
        projects: extraction.projects.length > 0
          ? extraction.projects.map((p) => ({ name: n2s(p.name), description: n2s(p.description), technologies: (p.technologies ?? []).join(', ') }))
          : prev.projects,
        educationDetails: extraction.education_details.length > 0
          ? extraction.education_details.map((e) => ({ institution: n2s(e.institution), degree: n2s(e.degree), specialization: n2s(e.specialization), dates: n2s(e.dates), cgpa: n2s(e.cgpa) }))
          : prev.educationDetails,
      };
      return next;
    });
    setExtractionApplied(true);
    setSaveMessage('Extraction applied to the editable fields below. Review, correct, then save.');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    formRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }

  function resolveConflict(field: string, value: string) {
    if (field === 'email') setField('email', value);
    else if (field === 'current_role') setField('current_role', value);
    setSaveMessage(`Using "${value}" for ${field.replaceAll('_', ' ')}. Review the field below before saving.`);
  }

  async function handleSave() {
    setFieldError(null);
    setSaveMessage(null);
    if (!form.name.trim()) {
      setFieldError('Name is required so matching and drafts can address founders correctly.');
      return;
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFieldError('Enter a valid email address, or leave it blank.');
      return;
    }
    setSaving(true);
    try {
      const updated = await updateProfile(formToUpdate(form));
      setSaved(updated);
      setForm(profileToForm(updated));
      setNoProfileYet(false);
      setExtractionApplied(true);
      setSaveMessage('Profile saved. Your structured profile now drives matching — head to discovery when ready.');
    } catch (err) {
      const described = describeError(err);
      setFieldError(described.detail ? `${described.title} ${described.detail}` : described.title);
    } finally {
      setSaving(false);
    }
  }

  const currentStep = uploading || uploadPercent !== null
    ? 0
    : extraction && !extractionApplied
      ? 1
      : saved
        ? 3
        : extraction
          ? 2
          : 0;

  if (loading) {
    return (
      <>
        <PageHeader title="Profile" description="Your skills and preferences drive every match score." />
        <Loading label="Loading profile" />
      </>
    );
  }
  if (error) {
    return (
      <>
        <PageHeader title="Profile" />
        <ErrorState title="Could not load your profile" detail={error} onRetry={() => void load()} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Profile"
        description="This is the evidence Relay matches against. Keep it accurate — every score and draft is grounded in what is stored here."
      />

      <div className="stage-stepper" aria-label="Profile setup progress">
        {STEPS.map((label, i) => (
          <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span className={`stage-step ${i === currentStep ? 'current' : i < currentStep ? 'done' : ''}`}>
              <span className="stage-badge">{i < currentStep ? <Check size={12} aria-hidden /> : i + 1}</span>
              {label}
            </span>
            {i < STEPS.length - 1 ? <span className="workflow-arrow" aria-hidden>→</span> : null}
          </span>
        ))}
      </div>

      {noProfileYet ? (
        <div className="banner banner-warning" role="status">
          No profile exists yet. Upload a resume to get started, or fill in the form below and save.
        </div>
      ) : null}
      {saveMessage ? (
        <div className="banner banner-success" role="status">{saveMessage}</div>
      ) : null}
      {fieldError ? (
        <div className="banner banner-error" role="alert">{fieldError}</div>
      ) : null}

      <section className="card" style={{ marginBottom: 20 }} aria-label="Resume upload">
        <h2 style={{ marginBottom: 6 }}>Resume</h2>
        <p className="muted-note" style={{ marginBottom: 16, maxWidth: 640 }}>
          Upload a PDF. Relay separates the summary, jobs, projects, education, skills, technologies,
          certifications and achievements — then you verify each group before it is saved.
        </p>
        <div
          className={`upload-zone${dragging ? ' dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); void handleFile(e.dataTransfer.files[0]); }}
        >
          <UploadCloud size={28} aria-hidden style={{ color: 'var(--ink-muted)' }} />
          <p style={{ marginTop: 10, fontWeight: 500 }}>
            {uploading ? 'Uploading and parsing your resume…' : 'Drag a PDF here, or choose a file'}
          </p>
          <p className="muted-note" style={{ marginTop: 4 }}>
            PDF only, up to 10 MB. {saved?.resume_filename ? `Current resume: ${saved.resume_filename}.` : ''}
          </p>
          <input
            ref={fileInputRef}
            id="resume-file"
            type="file"
            accept="application/pdf,.pdf"
            style={{ display: 'none' }}
            aria-label="Resume PDF file"
            onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          <button
            type="button"
            className="btn btn-secondary"
            style={{ marginTop: 14 }}
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? <Loader2 className="spin" size={16} aria-hidden /> : <FileUp size={16} aria-hidden />}
            Choose PDF
          </button>
          {uploadPercent !== null ? (
            <>
              <div className="progress-track" role="progressbar" aria-valuenow={uploadPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                <div className="progress-fill" style={{ width: `${uploadPercent}%` }} />
              </div>
              <p className="muted-note" style={{ marginTop: 8, fontSize: 13 }}>
                {uploadPercent < 100 ? `Uploading… ${uploadPercent}%` : 'Parsing sections and fields…'}
              </p>
            </>
          ) : null}
        </div>
      </section>

      {extraction ? (
        <ExtractionReview
          extraction={extraction}
          applied={extractionApplied}
          onApply={applyExtraction}
          onResolveConflict={resolveConflict}
        />
      ) : null}

      <section className="card" aria-label="Profile details" ref={formRef}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 6 }}>
          <h2>Profile details</h2>
          {saved ? (
            <Link className="btn btn-secondary btn-sm" to="/discover">
              Continue to discovery <ArrowRight size={14} aria-hidden />
            </Link>
          ) : null}
        </div>
        <p className="muted-note" style={{ marginBottom: 20 }}>
          Every group is editable. Saving stores the structured profile used for matching — summaries,
          jobs, projects and education stay distinct.
        </p>

        <form onSubmit={(e) => { e.preventDefault(); void handleSave(); }}>
          <h3 className="section-label">Identity</h3>
          <div className="form-grid">
            <div className="field">
              <FieldLabel htmlFor="profile-name">Full name</FieldLabel>
              <input id="profile-name" className="input" value={form.name} onChange={(e) => setField('name', e.target.value)} autoComplete="name" />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-email">Email</FieldLabel>
              <input id="profile-email" className="input" type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} autoComplete="email" />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-role">Current role</FieldLabel>
              <input id="profile-role" className="input" value={form.current_role} onChange={(e) => setField('current_role', e.target.value)} />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-location" hint="Where you are based">Location</FieldLabel>
              <input id="profile-location" className="input" value={form.location} onChange={(e) => setField('location', e.target.value)} />
            </div>
          </div>

          <div className="field">
            <FieldLabel htmlFor="profile-summary" hint="Your short introduction — kept separate from employment history">
              Professional summary
            </FieldLabel>
            <textarea id="profile-summary" className="input" rows={4} value={form.professional_summary} onChange={(e) => setField('professional_summary', e.target.value)} />
          </div>

          <h3 className="section-label" style={{ marginTop: 24 }}>Employment history</h3>
          {form.employment.length === 0 ? <p className="muted-note" style={{ marginBottom: 12 }}>No positions yet — add each role separately.</p> : null}
          {form.employment.map((entry, i) => (
            <div key={i} className="entry-editor">
              <div className="entry-editor-head">
                <span style={{ fontWeight: 500, fontSize: 14 }}>Position {i + 1}</span>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove position ${i + 1}`} onClick={() => setField('employment', form.employment.filter((_, j) => j !== i))}>
                  <Trash2 size={14} aria-hidden /> Remove
                </button>
              </div>
              <div className="form-grid">
                <div className="field">
                  <FieldLabel htmlFor={`emp-role-${i}`}>Role</FieldLabel>
                  <input id={`emp-role-${i}`} className="input" value={entry.role} onChange={(e) => updateEntry('employment', i, 'role', e.target.value)} />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`emp-org-${i}`}>Organization</FieldLabel>
                  <input id={`emp-org-${i}`} className="input" value={entry.organization} onChange={(e) => updateEntry('employment', i, 'organization', e.target.value)} />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`emp-dates-${i}`}>Dates</FieldLabel>
                  <input id={`emp-dates-${i}`} className="input" value={entry.dates} onChange={(e) => updateEntry('employment', i, 'dates', e.target.value)} placeholder="Jan 2022 – Present" />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`emp-desc-${i}`}>Description</FieldLabel>
                  <input id={`emp-desc-${i}`} className="input" value={entry.description} onChange={(e) => updateEntry('employment', i, 'description', e.target.value)} />
                </div>
              </div>
            </div>
          ))}
          <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom: 24 }} onClick={() => setField('employment', [...form.employment, { role: '', organization: '', dates: '', description: '' }])}>
            <Plus size={14} aria-hidden /> Add position
          </button>

          <h3 className="section-label">Projects</h3>
          {form.projects.length === 0 ? <p className="muted-note" style={{ marginBottom: 12 }}>No projects yet.</p> : null}
          {form.projects.map((entry, i) => (
            <div key={i} className="entry-editor">
              <div className="entry-editor-head">
                <span style={{ fontWeight: 500, fontSize: 14 }}>Project {i + 1}</span>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove project ${i + 1}`} onClick={() => setField('projects', form.projects.filter((_, j) => j !== i))}>
                  <Trash2 size={14} aria-hidden /> Remove
                </button>
              </div>
              <div className="form-grid">
                <div className="field">
                  <FieldLabel htmlFor={`proj-name-${i}`}>Name</FieldLabel>
                  <input id={`proj-name-${i}`} className="input" value={entry.name} onChange={(e) => updateEntry('projects', i, 'name', e.target.value)} />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`proj-tech-${i}`} hint="Comma-separated">Technologies</FieldLabel>
                  <input id={`proj-tech-${i}`} className="input" value={entry.technologies} onChange={(e) => updateEntry('projects', i, 'technologies', e.target.value)} />
                </div>
                <div className="field span-2">
                  <FieldLabel htmlFor={`proj-desc-${i}`}>Description</FieldLabel>
                  <textarea id={`proj-desc-${i}`} className="input" rows={2} value={entry.description} onChange={(e) => updateEntry('projects', i, 'description', e.target.value)} />
                </div>
              </div>
            </div>
          ))}
          <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom: 24 }} onClick={() => setField('projects', [...form.projects, { name: '', description: '', technologies: '' }])}>
            <Plus size={14} aria-hidden /> Add project
          </button>

          <h3 className="section-label">Education</h3>
          {form.educationDetails.length === 0 ? <p className="muted-note" style={{ marginBottom: 12 }}>No education entries yet.</p> : null}
          {form.educationDetails.map((entry, i) => (
            <div key={i} className="entry-editor">
              <div className="entry-editor-head">
                <span style={{ fontWeight: 500, fontSize: 14 }}>Education {i + 1}</span>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove education ${i + 1}`} onClick={() => setField('educationDetails', form.educationDetails.filter((_, j) => j !== i))}>
                  <Trash2 size={14} aria-hidden /> Remove
                </button>
              </div>
              <div className="form-grid">
                <div className="field">
                  <FieldLabel htmlFor={`edu-deg-${i}`}>Degree</FieldLabel>
                  <input id={`edu-deg-${i}`} className="input" value={entry.degree} onChange={(e) => updateEntry('educationDetails', i, 'degree', e.target.value)} placeholder="B.Tech" />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`edu-spec-${i}`}>Specialization</FieldLabel>
                  <input id={`edu-spec-${i}`} className="input" value={entry.specialization} onChange={(e) => updateEntry('educationDetails', i, 'specialization', e.target.value)} />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`edu-inst-${i}`}>Institution</FieldLabel>
                  <input id={`edu-inst-${i}`} className="input" value={entry.institution} onChange={(e) => updateEntry('educationDetails', i, 'institution', e.target.value)} />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`edu-dates-${i}`}>Dates</FieldLabel>
                  <input id={`edu-dates-${i}`} className="input" value={entry.dates} onChange={(e) => updateEntry('educationDetails', i, 'dates', e.target.value)} placeholder="2016-2020" />
                </div>
                <div className="field">
                  <FieldLabel htmlFor={`edu-cgpa-${i}`}>CGPA / GPA</FieldLabel>
                  <input id={`edu-cgpa-${i}`} className="input" value={entry.cgpa} onChange={(e) => updateEntry('educationDetails', i, 'cgpa', e.target.value)} placeholder="CGPA: 8.7" />
                </div>
              </div>
            </div>
          ))}
          <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom: 16 }} onClick={() => setField('educationDetails', [...form.educationDetails, { institution: '', degree: '', specialization: '', dates: '', cgpa: '' }])}>
            <Plus size={14} aria-hidden /> Add education
          </button>
          <div className="field">
            <FieldLabel htmlFor="profile-education" hint="Legacy one-line summary, kept in sync for older consumers">
              Education summary
            </FieldLabel>
            <textarea id="profile-education" className="input" rows={2} value={form.education} onChange={(e) => setField('education', e.target.value)} />
          </div>

          <h3 className="section-label" style={{ marginTop: 24 }}>Skills and technologies</h3>
          <div className="form-grid">
            <div className="field">
              <FieldLabel htmlFor="profile-skills" hint="Comma-separated — skills only, not tools or certifications">Skills</FieldLabel>
              <input id="profile-skills" className="input" value={form.skills} onChange={(e) => setField('skills', e.target.value)} />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-technologies" hint="Comma-separated languages, frameworks, databases, tools">Technologies</FieldLabel>
              <input id="profile-technologies" className="input" value={form.technologies} onChange={(e) => setField('technologies', e.target.value)} />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-certifications" hint="One per line">Certifications</FieldLabel>
              <textarea id="profile-certifications" className="input" rows={2} value={form.certifications} onChange={(e) => setField('certifications', e.target.value)} />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-achievements" hint="One per line">Achievements</FieldLabel>
              <textarea id="profile-achievements" className="input" rows={2} value={form.achievements} onChange={(e) => setField('achievements', e.target.value)} />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-interests" hint="Only if explicitly stated in your resume">Interests</FieldLabel>
              <input id="profile-interests" className="input" value={form.interests} onChange={(e) => setField('interests', e.target.value)} />
            </div>
          </div>

          <h3 className="section-label" style={{ marginTop: 24 }}>Preferences</h3>
          <div className="form-grid">
            <div className="field">
              <FieldLabel htmlFor="profile-locations" hint="Comma-separated preferred locations">Preferred locations</FieldLabel>
              <input id="profile-locations" className="input" value={form.preferred_locations} onChange={(e) => setField('preferred_locations', e.target.value)} />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-stages" hint="Comma-separated, e.g. seed, series-a">Preferred company stages</FieldLabel>
              <input id="profile-stages" className="input" value={form.preferred_company_stages} onChange={(e) => setField('preferred_company_stages', e.target.value)} />
            </div>
            <div className="field">
              <FieldLabel htmlFor="profile-industries" hint="Comma-separated, e.g. Fintech, SaaS">Preferred industries</FieldLabel>
              <input id="profile-industries" className="input" value={form.preferred_industries} onChange={(e) => setField('preferred_industries', e.target.value)} />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Loader2 className="spin" size={16} aria-hidden /> : <CheckCircle2 size={16} aria-hidden />}
              Save profile
            </button>
            {saved ? (
              <span className="muted-note">
                Last saved {new Date(saved.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
            ) : null}
          </div>
        </form>

        {saved?.resume_text ? (
          <details style={{ marginTop: 24 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 500, fontSize: 14 }}>
              Stored resume text ({saved.resume_filename ?? 'resume'})
            </summary>
            <div className="resume-preview" style={{ marginTop: 12 }}>{saved.resume_text}</div>
          </details>
        ) : null}
      </section>
    </>
  );

  function updateEntry<K extends 'employment' | 'projects' | 'educationDetails'>(
    group: K,
    index: number,
    key: string,
    value: string,
  ) {
    setForm((prev) => {
      const list = [...prev[group]] as unknown as Array<Record<string, string>>;
      const item = { ...(list[index] as Record<string, string>), [key]: value };
      list[index] = item;
      return { ...prev, [group]: list } as ProfileForm;
    });
  }
}

function metaOf(extraction: ResumeExtraction, field: string): ExtractedFieldMeta | undefined {
  return extraction.fields[field];
}

function ReviewRow(props: { label: string; value: React.ReactNode; meta?: ExtractedFieldMeta }) {
  return (
    <div className="review-row">
      <span className="review-label">{props.label}</span>
      <span className="review-value">{props.value}</span>
      <span className="review-meta">
        {props.meta ? (
          <ConfidenceMark confidence={props.meta.confidence} requiresConfirmation={props.meta.requires_confirmation} />
        ) : null}
      </span>
    </div>
  );
}

function NotFound() {
  return <span className="muted-note">Not found in resume</span>;
}

function ExtractionReview(props: {
  extraction: ResumeExtraction;
  applied: boolean;
  onApply: () => void;
  onResolveConflict: (field: string, value: string) => void;
}) {
  const { extraction, applied, onApply, onResolveConflict } = props;
  return (
    <section className="card card-enter" style={{ marginBottom: 20 }} aria-label="Extraction review">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 6 }}>
        <h2>Extraction review</h2>
        <button type="button" className="btn btn-primary btn-sm" onClick={onApply} disabled={applied}>
          {applied ? 'Applied to form below' : 'Apply to editable fields'}
        </button>
      </div>
      <p className="muted-note" style={{ marginBottom: 16, maxWidth: 680 }}>
        Proposed values grouped by meaning, each with its source section. Anything flagged
        “Needs review” or listed as conflicting should be confirmed before you save.
      </p>

      {extraction.warnings.length > 0 ? (
        <div className="banner banner-warning">{extraction.warnings.join(' ')}</div>
      ) : null}

      {extraction.conflicts.length > 0 ? (
        <div className="conflict-panel" role="alert">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}>Conflicting values to resolve</h3>
          {extraction.conflicts.map((conflict) => (
            <div key={conflict.field} style={{ marginBottom: 10 }}>
              <p style={{ fontSize: 14 }}>{conflict.message}</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {conflict.values.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onResolveConflict(conflict.field, value)}
                  >
                    Use “{value}”
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="review-group">
        <p className="review-group-title">Identity</p>
        <ReviewRow label="Name" value={extraction.name ?? <NotFound />} meta={metaOf(extraction, 'name')} />
        <ReviewRow label="Email" value={extraction.email ?? <NotFound />} meta={metaOf(extraction, 'email')} />
        <ReviewRow label="Location" value={extraction.location ?? <NotFound />} meta={metaOf(extraction, 'location')} />
        <ReviewRow label="Current role" value={extraction.current_role ?? <NotFound />} meta={metaOf(extraction, 'current_role')} />
      </div>

      <div className="review-group">
        <p className="review-group-title">Professional summary</p>
        <ReviewRow
          label="Summary"
          value={extraction.professional_summary ?? <NotFound />}
          meta={metaOf(extraction, 'professional_summary')}
        />
      </div>

      <div className="review-group">
        <p className="review-group-title">Employment history</p>
        {extraction.employment_history.length === 0 ? (
          <ReviewRow label="Positions" value={<NotFound />} meta={metaOf(extraction, 'employment_history')} />
        ) : (
          extraction.employment_history.map((entry, i) => (
            <ReviewRow
              key={i}
              label={entry.dates ?? `Position ${i + 1}`}
              value={
                <span>
                  <strong>{entry.role ?? 'Role not stated'}</strong>
                  {entry.organization ? ` — ${entry.organization}` : ''}
                  {entry.description ? <span style={{ display: 'block', color: 'var(--ink-secondary)', fontSize: 13 }}>{entry.description}</span> : null}
                </span>
              }
              meta={i === 0 ? metaOf(extraction, 'employment_history') : undefined}
            />
          ))
        )}
      </div>

      <div className="review-group">
        <p className="review-group-title">Projects</p>
        {extraction.projects.length === 0 ? (
          <ReviewRow label="Projects" value={<NotFound />} meta={metaOf(extraction, 'projects')} />
        ) : (
          extraction.projects.map((project, i) => (
            <ReviewRow
              key={i}
              label={project.name ?? `Project ${i + 1}`}
              value={
                <span>
                  {project.description ?? <span className="muted-note">No description extracted</span>}
                  {project.technologies.length > 0 ? (
                    <span style={{ display: 'block', marginTop: 4, color: 'var(--ink-muted)', fontSize: 12 }}>
                      {project.technologies.join(', ')}
                    </span>
                  ) : null}
                </span>
              }
              meta={i === 0 ? metaOf(extraction, 'projects') : undefined}
            />
          ))
        )}
      </div>

      <div className="review-group">
        <p className="review-group-title">Education</p>
        {extraction.education_details.length === 0 ? (
          <ReviewRow label="Education" value={<NotFound />} meta={metaOf(extraction, 'education')} />
        ) : (
          extraction.education_details.map((entry, i) => (
            <ReviewRow
              key={i}
              label={entry.dates ?? `Degree ${i + 1}`}
              value={
                <span>
                  {[entry.degree, entry.institution].filter(Boolean).join(', ')}
                  {entry.cgpa ? <span style={{ color: 'var(--ink-secondary)' }}> · {entry.cgpa}</span> : null}
                </span>
              }
              meta={i === 0 ? metaOf(extraction, 'education') : undefined}
            />
          ))
        )}
      </div>

      <div className="review-group">
        <p className="review-group-title">Skills and technologies</p>
        <ReviewRow label="Skills" value={extraction.skills.length > 0 ? extraction.skills.join(', ') : <NotFound />} meta={metaOf(extraction, 'skills')} />
        <ReviewRow label="Technologies" value={extraction.technologies.length > 0 ? extraction.technologies.join(', ') : <NotFound />} meta={metaOf(extraction, 'technologies')} />
        <ReviewRow label="Certifications" value={extraction.certifications.length > 0 ? extraction.certifications.join('; ') : <NotFound />} meta={metaOf(extraction, 'certifications')} />
        <ReviewRow label="Achievements" value={extraction.achievements.length > 0 ? extraction.achievements.join('; ') : <NotFound />} meta={metaOf(extraction, 'achievements')} />
        <ReviewRow label="Interests" value={extraction.interests.length > 0 ? extraction.interests.join(', ') : <NotFound />} meta={metaOf(extraction, 'interests')} />
      </div>
    </section>
  );
}
