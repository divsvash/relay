import { ArrowRight, CalendarDays, Compass, FileText } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState, PageHeader, Skeleton } from '../components/ui.js';
import { ApiError, describeError, getDashboard, getFounders, getProfile } from '../lib/api.js';
import { formatDateTime, relativeTime } from '../lib/format.js';
import type { CandidateProfile, Dashboard, FounderListItem } from '../lib/types.js';

export function OverviewPage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [founders, setFounders] = useState<FounderListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [dash, prof, founderList] = await Promise.all([
        getDashboard(),
        getProfile().catch((err: unknown) => {
          if (err instanceof ApiError && err.status === 404) return null;
          throw err;
        }),
        getFounders().catch(() => [] as FounderListItem[]),
      ]);
      setDashboard(dash);
      setProfile(prof);
      setProfileLoaded(true);
      setFounders(founderList);
    } catch (err) {
      const described = describeError(err);
      setError(described.detail ? `${described.title} ${described.detail}` : described.title);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, retryKey]);

  if (error) {
    return (
      <>
        <PageHeader title="Overview" />
        <ErrorState title="Could not load your overview" detail={error} onRetry={() => setRetryKey((k) => k + 1)} />
      </>
    );
  }
  if (!dashboard) {
    return (
      <>
        <PageHeader title="Overview" />
        <div className="stat-grid" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="stat-card">
              <Skeleton width={72} height={40} />
              <Skeleton width="72%" height={14} style={{ marginTop: 10 }} />
            </div>
          ))}
        </div>
        <Skeleton height={180} />
        <span className="visually-hidden" role="status">Loading overview…</span>
      </>
    );
  }

  const founderName = (id: string): string =>
    founders.find((f) => f.founder.id === id)?.founder.name ?? 'Founder';
  const activeOutreach =
    dashboard.outreach_by_status.contacted +
    dashboard.outreach_by_status.replied +
    dashboard.outreach_by_status.meeting_set;
  const hasProfile = profileLoaded && profile !== null;
  const isNew = dashboard.total_founders_discovered === 0 && !hasProfile;

  const nextAction =
    dashboard.drafts_awaiting_review > 0
      ? {
          title: 'Review your drafts',
          detail: `${dashboard.drafts_awaiting_review} draft${dashboard.drafts_awaiting_review === 1 ? '' : 's'} waiting for your approval.`,
          cta: 'Open drafts',
          to: '/drafts',
        }
      : !hasProfile
        ? {
            title: 'Complete your profile',
            detail: 'Matches are scored against your stored profile — two minutes of setup makes discovery useful.',
            cta: 'Set up profile',
            to: '/profile',
          }
        : dashboard.matches_available > 0
          ? {
              title: 'Strong matches are ready',
              detail: `${dashboard.matches_available} founder${dashboard.matches_available === 1 ? '' : 's'} meet the strong-match threshold (${dashboard.match_threshold}+).`,
              cta: 'View strong matches',
              to: '/discover?min_score=60',
            }
          : dashboard.upcoming_meetings_count > 0
            ? {
                title: 'Your next call is coming up',
                detail: `${dashboard.upcoming_meetings_count} upcoming meeting${dashboard.upcoming_meetings_count === 1 ? '' : 's'} scheduled.`,
                cta: 'View meetings',
                to: '/meetings',
              }
            : {
                title: 'Find your next founder',
                detail: 'Browse ranked founders with the evidence behind every score.',
                cta: 'Discover founders',
                to: '/discover',
              };

  return (
    <>
      <PageHeader
        title={profile?.name ? `Overview` : 'Overview'}
        description={
          profile?.name
            ? `${profile.name} — here is where your founder outreach stands.`
            : 'Find the right founders, understand why they are relevant, and start a meaningful conversation.'
        }
        actions={
          <>
            <Link className="btn btn-secondary" to="/profile">
              <FileText size={16} aria-hidden /> Profile
            </Link>
            <Link className="btn btn-primary" to="/discover">
              <Compass size={16} aria-hidden /> Discover founders
            </Link>
          </>
        }
      />

      <section className="next-action" aria-label="Next action">
        <div>
          <h2 style={{ fontSize: 20, marginBottom: 4 }}>{nextAction.title}</h2>
          <p style={{ color: 'var(--ink-secondary)', fontSize: 14 }}>{nextAction.detail}</p>
        </div>
        <Link className="btn btn-primary" to={nextAction.to}>
          {nextAction.cta} <ArrowRight size={15} aria-hidden />
        </Link>
      </section>

      {isNew ? (
        <section className="card" style={{ marginBottom: 24 }} aria-label="Getting started">
          <h2 style={{ marginBottom: 16 }}>Getting started</h2>
          <ol className="onboarding-steps">
            <li>
              <span className="step-number">{hasProfile ? '✓' : '1'}</span>
              <span>
                <strong>Upload your resume or complete your profile.</strong>
                <br />
                <span className="muted-note">Relay matches founders against the skills and preferences stored here.</span>{' '}
                <Link to="/profile">Go to profile</Link>
              </span>
            </li>
            <li>
              <span className="step-number">2</span>
              <span>
                <strong>Review ranked founders with their evidence.</strong>
                <br />
                <span className="muted-note">Every score shows its reasons and how much evidence backs it.</span>{' '}
                <Link to="/discover">Open discovery</Link>
              </span>
            </li>
            <li>
              <span className="step-number">3</span>
              <span>
                <strong>Generate and approve an outreach draft.</strong>
                <br />
                <span className="muted-note">Drafts only state facts supported by stored sources.</span>
              </span>
            </li>
          </ol>
        </section>
      ) : null}

      <div className="stat-grid" aria-label="Key numbers">
        <div className="stat-card">
          <div className="stat-value mono">{dashboard.total_founders_discovered}</div>
          <div className="stat-label">Founders discovered</div>
          <Link className="stat-link" to="/discover">
            Browse founders <ArrowRight size={13} aria-hidden />
          </Link>
        </div>
        <div className="stat-card">
          <div className="stat-value mono">{dashboard.matches_available}</div>
          <div className="stat-label">Strong matches (score {dashboard.match_threshold}+)</div>
          <Link className="stat-link" to="/discover?min_score=60">
            View strong matches <ArrowRight size={13} aria-hidden />
          </Link>
        </div>
        <div className="stat-card">
          <div className="stat-value mono">{dashboard.drafts_awaiting_review}</div>
          <div className="stat-label">Drafts awaiting review</div>
          <Link className="stat-link" to="/drafts">
            Review drafts <ArrowRight size={13} aria-hidden />
          </Link>
        </div>
        <div className="stat-card">
          <div className="stat-value mono">{activeOutreach}</div>
          <div className="stat-label">Active outreach conversations</div>
          <Link className="stat-link" to="/outreach">
            Open pipeline <ArrowRight size={13} aria-hidden />
          </Link>
        </div>
      </div>

      <div className="two-col">
        <section className="card" aria-label="Recent activity">
          <h2 className="section-label" style={{ fontFamily: 'inherit' }}>Recent activity</h2>
          {dashboard.recent_activity.length === 0 ? (
            <p className="muted-note">
              No activity yet. Your drafts, outreach moves and meetings will appear here as you use Relay.
            </p>
          ) : (
            <ul className="activity-list">
              {dashboard.recent_activity.map((item) => (
                <li key={`${item.type}-${item.id}`} className="activity-item">
                  <span className="activity-dot" aria-hidden />
                  <div>
                    <p className="activity-message">{item.message}</p>
                    <p className="activity-time">{relativeTime(item.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" aria-label="Upcoming meetings">
          <h2 className="section-label" style={{ fontFamily: 'inherit' }}>
            <CalendarDays size={15} aria-hidden style={{ verticalAlign: -2, marginRight: 6 }} />
            Upcoming meetings
          </h2>
          {dashboard.upcoming_meetings.length === 0 ? (
            <p className="muted-note">
              No upcoming meetings. When an outreach conversation reaches a booked call, it will be listed here.
            </p>
          ) : (
            dashboard.upcoming_meetings.map((meeting) => (
              <div key={meeting.id} className="meeting-row">
                <div>
                  <p style={{ fontWeight: 500 }}>{meeting.title}</p>
                  <p className="muted-note">with {founderName(meeting.founder_id)}</p>
                </div>
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--ink-secondary)' }}>
                  {formatDateTime(meeting.scheduled_at)}
                </span>
              </div>
            ))
          )}
          <p style={{ marginTop: 12 }}>
            <Link to="/meetings">Manage meetings</Link>
          </p>
        </section>
      </div>
    </>
  );
}
