import { CalendarDays, ExternalLink, Loader2, Pencil, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, FieldLabel, Loading, PageHeader, useToast } from '../components/ui.js';
import {
  createMeeting,
  describeError,
  getFounders,
  getMeetings,
  getOutreach,
  patchMeeting,
} from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import type { FounderListItem, Meeting, MeetingStatus, Outreach } from '../lib/types.js';

const STATUS_LABEL: Record<MeetingStatus, string> = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function toLocalInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface MeetingForm {
  outreachId: string;
  title: string;
  scheduledAt: string;
  meetingUrl: string;
  notes: string;
}

const EMPTY_FORM: MeetingForm = { outreachId: '', title: '', scheduledAt: '', meetingUrl: '', notes: '' };

export function MeetingsPage() {
  const toast = useToast();
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [outreachRows, setOutreachRows] = useState<Outreach[]>([]);
  const [founders, setFounders] = useState<FounderListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState<MeetingForm>(EMPTY_FORM);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<MeetingForm & { status: MeetingStatus }>({ ...EMPTY_FORM, status: 'scheduled' });
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [meetingList, outreachList, founderList] = await Promise.all([
        getMeetings(),
        getOutreach().catch(() => [] as Outreach[]),
        getFounders().catch(() => [] as FounderListItem[]),
      ]);
      setMeetings(meetingList);
      setOutreachRows(outreachList);
      setFounders(founderList);
    } catch (err) {
      const described = describeError(err);
      setError(described.detail ? `${described.title} ${described.detail}` : described.title);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, retryKey]);

  const founderOf = useCallback(
    (founderId: string): FounderListItem | undefined => founders.find((f) => f.founder.id === founderId),
    [founders],
  );

  const now = Date.now();
  const upcoming = useMemo(
    () =>
      (meetings ?? []).filter(
        (m) => m.status === 'scheduled' && new Date(m.scheduled_at).getTime() >= now,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meetings],
  );
  const past = useMemo(
    () =>
      (meetings ?? []).filter(
        (m) => !(m.status === 'scheduled' && new Date(m.scheduled_at).getTime() >= now),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meetings],
  );

  const schedulableOutreach = useMemo(
    () => outreachRows.filter((r) => r.status !== 'completed'),
    [outreachRows],
  );

  async function handleCreate() {
    setBanner(null);
    if (!createForm.outreachId) {
      setBanner({ kind: 'error', text: 'Choose an outreach conversation for this meeting.' });
      return;
    }
    if (!createForm.title.trim()) {
      setBanner({ kind: 'error', text: 'Give the meeting a title.' });
      return;
    }
    const when = new Date(createForm.scheduledAt);
    if (!createForm.scheduledAt || Number.isNaN(when.getTime())) {
      setBanner({ kind: 'error', text: 'Choose a valid date and time.' });
      return;
    }
    setCreating(true);
    try {
      const created = await createMeeting({
        outreach_id: createForm.outreachId,
        title: createForm.title.trim(),
        scheduled_at: when.toISOString(),
        ...(createForm.meetingUrl.trim() ? { meeting_url: createForm.meetingUrl.trim() } : {}),
        ...(createForm.notes.trim() ? { notes: createForm.notes.trim() } : {}),
      });
      setMeetings((prev) => (prev ? [...prev, created].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)) : [created]));
      setShowCreate(false);
      setCreateForm(EMPTY_FORM);
      setBanner({ kind: 'success', text: 'Meeting scheduled.' });
      toast.push('Meeting scheduled');
      // Scheduling for a replied outreach advances it server-side; refresh to reflect that.
      void load();
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.detail ? `${described.title} ${described.detail}` : described.title });
    } finally {
      setCreating(false);
    }
  }

  function startEdit(meeting: Meeting) {
    setEditingId(meeting.id);
    setEditForm({
      outreachId: meeting.outreach_id,
      title: meeting.title,
      scheduledAt: toLocalInputValue(meeting.scheduled_at),
      meetingUrl: meeting.meeting_url ?? '',
      notes: meeting.notes,
      status: meeting.status,
    });
  }

  async function handleSaveEdit() {
    if (!editingId) return;
    const when = new Date(editForm.scheduledAt);
    if (Number.isNaN(when.getTime())) {
      setBanner({ kind: 'error', text: 'Choose a valid date and time.' });
      return;
    }
    setSavingEdit(true);
    setBanner(null);
    try {
      const updated = await patchMeeting(editingId, {
        title: editForm.title.trim(),
        scheduled_at: when.toISOString(),
        meeting_url: editForm.meetingUrl.trim() ? editForm.meetingUrl.trim() : null,
        notes: editForm.notes,
        status: editForm.status,
      });
      setMeetings((prev) => (prev ? prev.map((m) => (m.id === updated.id ? updated : m)) : prev));
      setEditingId(null);
      setBanner({ kind: 'success', text: 'Meeting updated.' });
      toast.push('Meeting updated');
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.detail ? `${described.title} ${described.detail}` : described.title });
    } finally {
      setSavingEdit(false);
    }
  }

  if (error) {
    return (
      <>
        <PageHeader title="Meetings" />
        <ErrorState title="Could not load meetings" detail={error} onRetry={() => setRetryKey((k) => k + 1)} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Meetings"
        description="Scheduled calls with founders, and how they landed. Booking a meeting for a replied conversation moves that outreach to Meeting set."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setShowCreate((v) => !v)} aria-expanded={showCreate}>
            <Plus size={16} aria-hidden /> Schedule meeting
          </button>
        }
      />

      {banner ? (
        <div className={`banner ${banner.kind === 'success' ? 'banner-success' : 'banner-error'}`} role={banner.kind === 'error' ? 'alert' : 'status'}>
          {banner.text}
        </div>
      ) : null}

      {showCreate ? (
        <section className="card" style={{ marginBottom: 20 }} aria-label="Schedule a meeting">
          <h2 style={{ marginBottom: 16 }}>Schedule a meeting</h2>
          {schedulableOutreach.length === 0 ? (
            <p className="muted-note">
              No active outreach conversations to schedule against yet. <Link to="/outreach">Start outreach</Link> first.
            </p>
          ) : (
            <>
              <div className="form-grid">
                <div className="field">
                  <FieldLabel htmlFor="meeting-outreach">Outreach conversation</FieldLabel>
                  <select
                    id="meeting-outreach"
                    className="input"
                    value={createForm.outreachId}
                    onChange={(e) => setCreateForm((f) => ({ ...f, outreachId: e.target.value }))}
                  >
                    <option value="">Choose a conversation…</option>
                    {schedulableOutreach.map((row) => {
                      const context = founderOf(row.founder_id);
                      return (
                        <option key={row.id} value={row.id}>
                          {context?.founder.name ?? 'Founder'}
                          {context?.startup ? ` — ${context.startup.name}` : ''} ({row.status.replace('_', ' ')})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="field">
                  <FieldLabel htmlFor="meeting-when">Date and time</FieldLabel>
                  <input
                    id="meeting-when"
                    className="input"
                    type="datetime-local"
                    value={createForm.scheduledAt}
                    onChange={(e) => setCreateForm((f) => ({ ...f, scheduledAt: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <FieldLabel htmlFor="meeting-title">Title</FieldLabel>
                  <input
                    id="meeting-title"
                    className="input"
                    value={createForm.title}
                    onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="Intro call"
                  />
                </div>
                <div className="field">
                  <FieldLabel htmlFor="meeting-url" hint="Optional">Meeting link</FieldLabel>
                  <input
                    id="meeting-url"
                    className="input"
                    type="url"
                    value={createForm.meetingUrl}
                    onChange={(e) => setCreateForm((f) => ({ ...f, meetingUrl: e.target.value }))}
                    placeholder="https://…"
                  />
                </div>
                <div className="field span-2">
                  <FieldLabel htmlFor="meeting-notes" hint="Optional">Notes</FieldLabel>
                  <textarea
                    id="meeting-notes"
                    className="input"
                    rows={2}
                    value={createForm.notes}
                    onChange={(e) => setCreateForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>
              </div>
              <button type="button" className="btn btn-primary" disabled={creating} onClick={() => void handleCreate()}>
                {creating ? <Loader2 className="spin" size={16} aria-hidden /> : <CalendarDays size={16} aria-hidden />}
                Schedule meeting
              </button>
            </>
          )}
        </section>
      ) : null}

      {!meetings ? (
        <Loading label="Loading meetings" />
      ) : meetings.length === 0 ? (
        <EmptyState
          title="No meetings yet"
          detail="Booked calls with founders will appear here, separated into upcoming and past. Scheduling from a replied outreach conversation also advances it in your pipeline."
          actionLabel="Open outreach pipeline"
          actionTo="/outreach"
        />
      ) : (
        <>
          <h2 style={{ marginBottom: 14 }}>Upcoming</h2>
          {upcoming.length === 0 ? (
            <p className="muted-note" style={{ marginBottom: 24 }}>Nothing scheduled ahead.</p>
          ) : (
            <div style={{ marginBottom: 28 }}>
              {upcoming.map((meeting) => (
                <MeetingCard
                  key={meeting.id}
                  meeting={meeting}
                  founderName={founderOf(meeting.founder_id)?.founder.name}
                  startupName={founderOf(meeting.founder_id)?.startup?.name}
                  editing={editingId === meeting.id}
                  editForm={editForm}
                  setEditForm={setEditForm}
                  saving={savingEdit}
                  onEdit={() => startEdit(meeting)}
                  onCancel={() => setEditingId(null)}
                  onSave={() => void handleSaveEdit()}
                />
              ))}
            </div>
          )}

          <h2 style={{ marginBottom: 14 }}>Past and closed</h2>
          {past.length === 0 ? (
            <p className="muted-note">No past meetings yet.</p>
          ) : (
            past.map((meeting) => (
              <MeetingCard
                key={meeting.id}
                meeting={meeting}
                founderName={founderOf(meeting.founder_id)?.founder.name}
                startupName={founderOf(meeting.founder_id)?.startup?.name}
                editing={editingId === meeting.id}
                editForm={editForm}
                setEditForm={setEditForm}
                saving={savingEdit}
                onEdit={() => startEdit(meeting)}
                onCancel={() => setEditingId(null)}
                onSave={() => void handleSaveEdit()}
              />
            ))
          )}
        </>
      )}
    </>
  );
}

function MeetingCard(props: {
  meeting: Meeting;
  founderName?: string;
  startupName?: string;
  editing: boolean;
  editForm: MeetingForm & { status: MeetingStatus };
  setEditForm: React.Dispatch<React.SetStateAction<MeetingForm & { status: MeetingStatus }>>;
  saving: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const { meeting } = props;
  const date = new Date(meeting.scheduled_at);
  const day = Number.isNaN(date.getTime()) ? '—' : String(date.getDate());
  const month = Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(date);

  if (props.editing) {
    const form = props.editForm;
    return (
      <div className="meeting-card" style={{ gridTemplateColumns: '1fr' }}>
        <div className="form-grid">
          <div className="field">
            <FieldLabel htmlFor={`meeting-edit-title-${meeting.id}`}>Title</FieldLabel>
            <input
              id={`meeting-edit-title-${meeting.id}`}
              className="input"
              value={form.title}
              onChange={(e) => props.setEditForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="field">
            <FieldLabel htmlFor={`meeting-edit-when-${meeting.id}`}>Date and time</FieldLabel>
            <input
              id={`meeting-edit-when-${meeting.id}`}
              className="input"
              type="datetime-local"
              value={form.scheduledAt}
              onChange={(e) => props.setEditForm((f) => ({ ...f, scheduledAt: e.target.value }))}
            />
          </div>
          <div className="field">
            <FieldLabel htmlFor={`meeting-edit-url-${meeting.id}`}>Meeting link</FieldLabel>
            <input
              id={`meeting-edit-url-${meeting.id}`}
              className="input"
              type="url"
              value={form.meetingUrl}
              onChange={(e) => props.setEditForm((f) => ({ ...f, meetingUrl: e.target.value }))}
              placeholder="https://… (leave blank to clear)"
            />
          </div>
          <div className="field">
            <FieldLabel htmlFor={`meeting-edit-status-${meeting.id}`}>Status</FieldLabel>
            <select
              id={`meeting-edit-status-${meeting.id}`}
              className="input"
              value={form.status}
              onChange={(e) => props.setEditForm((f) => ({ ...f, status: e.target.value as MeetingStatus }))}
            >
              <option value="scheduled">Scheduled</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div className="field span-2">
            <FieldLabel htmlFor={`meeting-edit-notes-${meeting.id}`}>Notes</FieldLabel>
            <textarea
              id={`meeting-edit-notes-${meeting.id}`}
              className="input"
              rows={2}
              value={form.notes}
              onChange={(e) => props.setEditForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={props.saving} onClick={props.onSave}>
            {props.saving ? <Loader2 className="spin" size={16} aria-hidden /> : null}
            Save changes
          </button>
          <button type="button" className="btn btn-ghost" disabled={props.saving} onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="meeting-card">
      <div className="date-block" aria-hidden>
        <div className="date-day">{day}</div>
        <div className="date-month">{month}</div>
      </div>
      <div>
        <p style={{ fontWeight: 600 }}>{meeting.title}</p>
        <p className="muted-note" style={{ marginTop: 2 }}>
          {formatDateTime(meeting.scheduled_at)}
          {props.founderName ? ` · with ${props.founderName}` : ''}
          {props.startupName ? ` (${props.startupName})` : ''}
        </p>
        {meeting.notes ? (
          <p style={{ color: 'var(--ink-secondary)', fontSize: 14, marginTop: 6 }}>{meeting.notes}</p>
        ) : null}
        {meeting.meeting_url ? (
          <p style={{ marginTop: 8 }}>
            <a href={meeting.meeting_url} target="_blank" rel="noreferrer">
              Join meeting <ExternalLink size={13} aria-hidden />
            </a>
          </p>
        ) : null}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
        <span className={`status-chip status-${meeting.status}`}>{STATUS_LABEL[meeting.status]}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={props.onEdit}>
          <Pencil size={13} aria-hidden /> Edit
        </button>
      </div>
    </div>
  );
}
