import { ArrowLeft, ExternalLink, FileText, Loader2, Mail } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Chip,
  DimensionBars,
  ErrorState,
  ExpandableSection,
  Loading,
  ScoreDisplay,
  SourceList,
} from '../components/ui.js';
import { ApiError, describeError, generateDraft, getFounder, getProfile } from '../lib/api.js';
import { DIMENSION_LABELS } from '../lib/format.js';
import type { CandidateProfile, FounderDetail } from '../lib/types.js';

const EMAIL_STATUS_LABEL: Record<string, string> = {
  unknown: 'Unknown — not published in the research data',
  publicly_published: 'Publicly published',
  pattern_inferred: 'Pattern inferred — not verified',
  verified: 'Verified',
  invalid: 'Invalid',
};

export function FounderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<FounderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<{ title: string; detail: string | null } | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      const result = await getFounder(id);
      setDetail(result);
    } catch (err) {
      const described = describeError(err);
      setError(described.detail ? `${described.title} ${described.detail}` : described.title);
    }
    try {
      const prof = await getProfile();
      setProfile(prof);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) setProfile(null);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load, retryKey]);

  async function handleGenerate() {
    if (!detail || !profile) return;
    setGenerating(true);
    setGenerateError(null);
    try {
      const draft = await generateDraft(detail.founder.id, profile.id);
      navigate(`/drafts?draft=${draft.id}`);
    } catch (err) {
      const described = describeError(err);
      setGenerateError({ title: described.title, detail: described.detail });
    } finally {
      setGenerating(false);
    }
  }

  if (error) {
    return (
      <>
        <BackLink />
        <ErrorState title="Could not load this founder" detail={error} onRetry={() => setRetryKey((k) => k + 1)} />
      </>
    );
  }
  if (!detail) {
    return (
      <>
        <BackLink />
        <Loading label="Loading founder" />
      </>
    );
  }

  const { founder, startup, match } = detail;
  const locationText = [startup?.headquarters, ...(startup?.locations ?? [])].filter(Boolean).join(' · ');

  return (
    <>
      <BackLink />
      <div className="detail-grid">
        <div>
          <section className="card" aria-label="Founder profile" style={{ marginBottom: 16 }}>
            <div className="identity-band">
              <h1 style={{ fontSize: 34 }}>{founder.name}</h1>
              {founder.designation ? <p style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>{founder.designation}</p> : null}
              {startup ? (
                <p style={{ marginTop: 10 }}>
                  at{' '}
                  {startup.website ? (
                    <a href={startup.website} target="_blank" rel="noreferrer">
                      {startup.name} <ExternalLink size={13} aria-hidden />
                    </a>
                  ) : (
                    <strong>{startup.name}</strong>
                  )}
                </p>
              ) : null}
            </div>

            {founder.bio ? (
              <ExpandableSection title="Background">
                <p className="preserve-lines" style={{ color: 'var(--ink-secondary)', paddingBottom: 12 }}>{founder.bio}</p>
              </ExpandableSection>
            ) : null}

            <div className="kv-grid" style={{ marginBottom: 4 }}>
              {startup?.industry ? (
                <div>
                  <p className="kv-label">Industry</p>
                  <p className="kv-value">{startup.industry}</p>
                </div>
              ) : null}
              {startup?.stage ? (
                <div>
                  <p className="kv-label">Stage</p>
                  <p className="kv-value">{startup.stage}</p>
                </div>
              ) : null}
              {locationText ? (
                <div>
                  <p className="kv-label">Location</p>
                  <p className="kv-value">{locationText}</p>
                </div>
              ) : null}
              {startup?.size ? (
                <div>
                  <p className="kv-label">Team size</p>
                  <p className="kv-value">{startup.size}</p>
                </div>
              ) : null}
              {startup?.founded_year ? (
                <div>
                  <p className="kv-label">Founded</p>
                  <p className="kv-value mono">{startup.founded_year}</p>
                </div>
              ) : null}
              {startup?.domain ? (
                <div>
                  <p className="kv-label">Domain</p>
                  <p className="kv-value">{startup.domain}</p>
                </div>
              ) : null}
            </div>

            <div style={{ marginTop: 20 }}>
              <TextSection title="Experience" value={founder.experience} />
              <TextSection title="Education" value={founder.education} />
              {founder.skills.length > 0 ? (
                <div style={{ marginBottom: 16 }}>
                  <h3 className="section-label" style={{ fontFamily: 'inherit' }}>Skills</h3>
                  <p style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {founder.skills.map((skill) => (
                      <Chip key={skill}>{skill}</Chip>
                    ))}
                  </p>
                </div>
              ) : null}
              {startup?.technologies && startup.technologies.length > 0 ? (
                <div style={{ marginBottom: 16 }}>
                  <h3 className="section-label" style={{ fontFamily: 'inherit' }}>Startup technologies</h3>
                  <p style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {startup.technologies.map((tech) => (
                      <Chip key={tech}>{tech}</Chip>
                    ))}
                  </p>
                </div>
              ) : null}
              {startup?.hiring_signals && startup.hiring_signals.length > 0 ? (
                <div style={{ marginBottom: 16 }}>
                  <h3 className="section-label" style={{ fontFamily: 'inherit' }}>Recorded hiring signals</h3>
                  <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ink-secondary)', fontSize: 14 }}>
                    {startup.hiring_signals.map((signal) => (
                      <li key={signal}>{signal}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </section>

          <section className="card" aria-label="Sources and evidence">
            <h2 style={{ marginBottom: 16 }}>Sources and evidence</h2>
            <p className="muted-note" style={{ marginBottom: 16 }}>
              Every fact on this page traces to a recorded source. Open them to audit the research.
            </p>
            <SourceList sources={detail.founder_sources} heading="Founder sources" />
            <div style={{ marginTop: 20 }}>
              <SourceList sources={detail.startup_sources} heading="Startup sources" />
            </div>
          </section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card" aria-label="Match explanation">
            <h2 style={{ marginBottom: 16 }}>Why this founder is relevant</h2>
            {match ? (
              <>
                <ScoreDisplay match={match} size="lg" />
                {match.match_reasons.length > 0 ? (
                  <ul style={{ margin: '16px 0', paddingLeft: 18, color: 'var(--ink-secondary)', fontSize: 14 }}>
                    {match.match_reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted-note" style={{ margin: '16px 0' }}>
                    No strong overlap dimensions were found between your profile and this founder or startup.
                  </p>
                )}
                <DimensionBars match={match} />
                {(match.weak_dimensions.length > 0 || match.missing_dimensions.length > 0) && (
                  <div style={{ marginTop: 20 }}>
                    <h3 className="section-label" style={{ fontFamily: 'inherit' }}>Gaps to weigh</h3>
                    {match.weak_dimensions.length > 0 ? (
                      <p style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                        Weak: {match.weak_dimensions.map((d) => DIMENSION_LABELS[d]).join(', ')}.
                      </p>
                    ) : null}
                    {match.missing_dimensions.length > 0 ? (
                      <p style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                        Insufficient evidence: {match.missing_dimensions.map((d) => DIMENSION_LABELS[d]).join(', ')}.
                        These dimensions earned no points.
                      </p>
                    ) : null}
                  </div>
                )}
              </>
            ) : (
              <p className="muted-note">
                No match score yet. <Link to="/profile">Complete your profile</Link> and Relay will explain
                relevance against this founder.
              </p>
            )}
          </section>

          <section className="card" aria-label="Contact information">
            <h2 style={{ marginBottom: 8 }}>
              <Mail size={18} aria-hidden style={{ verticalAlign: -3, marginRight: 8 }} />
              Contact information
            </h2>
            <div className="contact-row">
              <span className="contact-label">Email</span>
              <span className="contact-value">
                {founder.email ? (
                  founder.email
                ) : (
                  <span className="contact-unavailable">Contact details unavailable</span>
                )}
              </span>
            </div>
            <div className="contact-row">
              <span className="contact-label">Email status</span>
              <span className="contact-value" style={{ fontWeight: 400, color: 'var(--ink-secondary)' }}>
                {EMAIL_STATUS_LABEL[founder.email_status] ?? founder.email_status}
              </span>
            </div>
            <div className="contact-row">
              <span className="contact-label">LinkedIn</span>
              <span className="contact-value">
                {founder.linkedin_url ? (
                  <a href={founder.linkedin_url} target="_blank" rel="noreferrer">
                    View profile <ExternalLink size={13} aria-hidden />
                  </a>
                ) : (
                  <span className="contact-unavailable">Contact details unavailable</span>
                )}
              </span>
            </div>
            <p className="muted-note" style={{ marginTop: 12 }}>
              Relay never invents or infers contact details. Drafts are for your review and the restricted test-send only.
            </p>
          </section>

          <section className="card" aria-label="Outreach draft">
            <h2 style={{ marginBottom: 8 }}>Outreach draft</h2>
            {profile ? (
              <>
                <p className="muted-note" style={{ marginBottom: 14 }}>
                  Generate a draft grounded only in stored evidence about you, this founder, and {startup?.name ?? 'their startup'}.
                </p>
                {generateError ? (
                  <div className="banner banner-warning" role="alert">
                    <strong>{generateError.title}</strong>
                    {generateError.detail ? <div style={{ marginTop: 6 }}>{generateError.detail}</div> : null}
                    <div style={{ marginTop: 8 }}>
                      Nothing was drafted. Strengthen your profile or wait for richer founder research.
                    </div>
                  </div>
                ) : null}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleGenerate()}
                  disabled={generating}
                  style={{ width: '100%' }}
                >
                  {generating ? <Loader2 className="spin" size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
                  Generate outreach draft
                </button>
              </>
            ) : (
              <>
                <p className="muted-note" style={{ marginBottom: 14 }}>
                  Add your candidate profile first — drafts are written from your stored experience and skills.
                </p>
                <Link className="btn btn-primary" to="/profile" style={{ width: '100%' }}>
                  <FileText size={16} aria-hidden /> Complete your profile
                </Link>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function BackLink() {
  return (
    <p style={{ marginBottom: 16 }}>
      <Link to="/discover">
        <ArrowLeft size={15} aria-hidden style={{ verticalAlign: -2, marginRight: 6 }} />
        Back to discovery
      </Link>
    </p>
  );
}

function TextSection({ title, value }: { title: string; value: string | null }) {
  return (
    <ExpandableSection title={title}>
      <div style={{ paddingBottom: 12 }}>
        {value ? (
          <p className="preserve-lines" style={{ color: 'var(--ink-secondary)', fontSize: 14 }}>{value}</p>
        ) : (
          <p className="muted-note">Not provided in the research dataset.</p>
        )}
      </div>
    </ExpandableSection>
  );
}
