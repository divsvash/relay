import { CalendarDays, Compass, FileText, Home, User, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from './components/ui.js';
import { ApiError, getProfile } from './lib/api.js';
import type { CandidateProfile } from './lib/types.js';
import { DiscoverPage } from './pages/DiscoverPage.js';
import { DraftsPage } from './pages/DraftsPage.js';
import { FounderDetailPage } from './pages/FounderDetailPage.js';
import { MeetingsPage } from './pages/MeetingsPage.js';
import { OutreachPage } from './pages/OutreachPage.js';
import { OverviewPage } from './pages/Overview.js';
import { ProfilePage } from './pages/ProfilePage.js';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: Home, end: true },
  { to: '/discover', label: 'Discover', icon: Compass, end: false },
  { to: '/drafts', label: 'Drafts', icon: FileText, end: false },
  { to: '/outreach', label: 'Outreach', icon: Users, end: false },
  { to: '/meetings', label: 'Meetings', icon: CalendarDays, end: false },
  { to: '/profile', label: 'Profile', icon: User, end: false },
];

function Layout() {
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [profileChecked, setProfileChecked] = useState(false);
  const location = useLocation();

  useEffect(() => {
    let cancelled = false;
    getProfile()
      .then((prof) => {
        if (!cancelled) setProfile(prof);
      })
      .catch((err: unknown) => {
        if (!cancelled && !(err instanceof ApiError && err.status === 404)) {
          // Sidebar summary is supplementary; pages surface real errors.
        }
      })
      .finally(() => {
        if (!cancelled) setProfileChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="wordmark" to="/" aria-label="Relay home">
          <span className="wordmark-mark" aria-hidden>R</span>
          <span>
            <span className="wordmark-text">Relay</span>
            <span className="wordmark-sub">Founder discovery for engineers</span>
          </span>
        </Link>

        <nav className="sidebar-nav" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
                aria-current={undefined}
              >
                <Icon size={17} strokeWidth={1.75} aria-hidden />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-profile">
          {profile ? (
            <>
              <p className="sidebar-profile-name">{profile.name}</p>
              <p className="sidebar-profile-role">
                {profile.current_role || 'Candidate profile'}
                {profile.preferred_locations.length > 0
                  ? ` · ${profile.preferred_locations.join(', ')}`
                  : ''}
              </p>
            </>
          ) : profileChecked ? (
            <p className="sidebar-profile-empty">
              No profile yet.{' '}
              <Link to="/profile">Set up your profile</Link>
            </p>
          ) : (
            <p className="sidebar-profile-empty">Loading profile…</p>
          )}
        </div>
      </aside>

      <main className="main-content" id="main">
        <a className="skip-link" href="#main-content-start">
          Skip to content
        </a>
        <div id="main-content-start" className="page-transition" key={location.pathname}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/founders/:id" element={<FounderDetailPage />} />
        <Route path="/drafts" element={<DraftsPage />} />
        <Route path="/outreach" element={<OutreachPage />} />
        <Route path="/meetings" element={<MeetingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ToastProvider>
  );
}
