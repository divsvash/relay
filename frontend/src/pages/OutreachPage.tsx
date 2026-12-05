import { ArrowRight, History, Loader2, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, FieldLabel, Loading, PageHeader, useToast } from '../components/ui.js';
import {
  createOutreach,
  describeError,
  getFounders,
  getOutreach,
  getOutreachById,
  patchOutreach,
} from '../lib/api.js';
import { formatDateTime, relativeTime } from '../lib/format.js';
import type { FounderListItem, Outreach, OutreachStatus } from '../lib/types.js';

const STAGES: Array<{ status: OutreachStatus; label: string; nextLabel?: string; empty: string }> = [
  { status: 'contacted', label: 'Contacted', nextLabel: 'Mark replied', empty: 'No founders contacted yet. Start outreach from a founder page after approving a draft.' },
  { status: 'replied', label: 'Replied', nextLabel: 'Meeting set', empty: 'No replies recorded yet. Move a contacted founder here when they respond.' },
  { status: 'meeting_set', label: 'Meeting set', nextLabel: 'Mark completed', empty: 'No meetings booked yet. Scheduling a meeting for a replied outreach moves it here automatically.' },
  { status: 'completed', label: 'Completed', empty: 'Nothing completed yet. Finished conversations collect here.' },
];

export function OutreachPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Outreach[] | null>(null);
  const [founders, setFounders] = useState<FounderListItem[]>([]);
  const [detail, setDetail] = useState<Outreach | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [newFounderId, setNewFounderId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [outreachRows, founderList] = await Promise.all([
        getOutreach(),
        getFounders().catch(() => [] as FounderListItem[]),
      ]);
      setRows(outreachRows);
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

  const openDetail = useCallback(async (id: string) => {
    setBanner(null);
    try {
      const full = await getOutreachById(id);
      setDetail(full);
      setNotesDraft(full.notes);
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.title });
    }
  }, []);

  async function advance(row: Outreach) {
    const stageIndex = STAGES.findIndex((s) => s.status === row.status);
    const next = STAGES[stageIndex + 1];
    if (!next) return;
    setBusyId(row.id);
    setBanner(null);
    try {
      const updated = await patchOutreach(row.id, { status: next.status });
      setRows((prev) => (prev ? prev.map((r) => (r.id === row.id ? { ...r, ...updated } : r)) : prev));
      if (detail?.id === row.id) {
        setDetail({ ...updated });
        setNotesDraft(updated.notes);
      }
      setBanner({ kind: 'success', text: `Moved to ${next.label}.` });
      toast.push(`Moved to ${next.label}`);
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.detail ? `${described.title} ${described.detail}` : described.title });
    } finally {
      setBusyId(null);
    }
  }

  async function saveNotes() {
    if (!detail) return;
    setBusyId(detail.id);
    setBanner(null);
    try {
      const updated = await patchOutreach(detail.id, { notes: notesDraft });
      setRows((prev) => (prev ? prev.map((r) => (r.id === detail.id ? { ...r, ...updated } : r)) : prev));
      setDetail((prev) => (prev ? { ...prev, ...updated } : prev));
      setBanner({ kind: 'success', text: 'Notes saved.' });
      toast.push('Notes saved');
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.title });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreate() {
    if (!newFounderId) {
      setBanner({ kind: 'error', text: 'Choose a founder to start outreach.' });
      return;
    }
    setCreating(true);
    setBanner(null);
    try {
      const created = await createOutreach({ founder_id: newFounderId, notes: newNotes.trim() || undefined });
      setRows((prev) => (prev ? [created, ...prev] : [created]));
      setShowCreate(false);
      setNewFounderId('');
      setNewNotes('');
      setBanner({ kind: 'success', text: 'Outreach started. It appears under Contacted.' });
      toast.push('Outreach started');
      void openDetail(created.id);
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.detail ? `${described.title} ${described.detail}` : described.title });
    } finally {
      setCreating(false);
    }
  }

  const detailStageIndex = detail ? STAGES.findIndex((s) => s.status === detail.status) : -1;
  const detailNext = detailStageIndex >= 0 ? STAGES[detailStageIndex + 1] : undefined;

  const foundersWithoutActive = useMemo(() => {
    if (!rows) return founders;
    const activeIds = new Set(rows.filter((r) => r.status !== 'completed').map((r) => r.founder_id));
    return founders.filter((f) => !activeIds.has(f.founder.id));
  }, [founders, rows]);

  if (error) {
    return (
      <>
        <PageHeader title="Outreach" />
        <ErrorState title="Could not load outreach" detail={error} onRetry={() => setRetryKey((k) => k + 1)} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Outreach"
        description="Your founder conversations, one stage at a time. Stages advance in order — the pipeline records every move."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setShowCreate((v) => !v)} aria-expanded={showCreate}>
            <Plus size={16} aria-hidden /> New outreach
          </button>
        }
      />

      {banner ? (
        <div className={`banner ${banner.kind === 'success' ? 'banner-success' : 'banner-error'}`} role={banner.kind === 'error' ? 'alert' : 'status'}>
          {banner.text}
        </div>
      ) : null}

      {showCreate ? (
        <section className="card" style={{ marginBottom: 20 }} aria-label="Start outreach">
          <h2 style={{ marginBottom: 16 }}>Start outreach</h2>
          <div className="form-grid">
            <div className="field">
              <FieldLabel htmlFor="outreach-founder">Founder</FieldLabel>
              <select
                id="outreach-founder"
                className="input"
                value={newFounderId}
                onChange={(e) => setNewFounderId(e.target.value)}
              >
                <option value="">Choose a founder…</option>
                {foundersWithoutActive.map((item) => (
                  <option key={item.founder.id} value={item.founder.id}>
                    {item.founder.name}
                    {item.startup ? ` — ${item.startup.name}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <FieldLabel htmlFor="outreach-notes" hint="Optional, recorded in the activity history">
                Initial notes
              </FieldLabel>
              <input
                id="outreach-notes"
                className="input"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="How you first reached out"
              />
            </div>
          </div>
          <button type="button" className="btn btn-primary" disabled={creating} onClick={() => void handleCreate()}>
            {creating ? <Loader2 className="spin" size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
            Start outreach
          </button>
        </section>
      ) : null}

      {!rows ? (
        <Loading label="Loading outreach" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No outreach yet"
          detail="When you approve a draft and begin a conversation, it will be tracked here from first contact to completed."
          actionLabel="Discover founders"
          actionTo="/discover"
        />
      ) : (
        <div className="kanban" role="group" aria-label="Outreach pipeline by stage">
          {STAGES.map((stage) => {
            const stageRows = rows.filter((r) => r.status === stage.status);
            return (
              <section key={stage.status} className="kanban-column" aria-label={`${stage.label}: ${stageRows.length} conversations`}>
                <div className="kanban-heading">
                  <h2>{stage.label}</h2>
                  <span className="kanban-count">{stageRows.length}</span>
                </div>
                {stageRows.length === 0 ? (
                  <div className="kanban-empty">{stage.empty}</div>
                ) : (
                  stageRows.map((row, rowIndex) => {
                    const context = founderOf(row.founder_id);
                    const isNext = STAGES.findIndex((s) => s.status === row.status) < STAGES.length - 1;
                    return (
                      <div key={row.id} className="kanban-card card-enter" style={{ animationDelay: `${Math.min(rowIndex, 6) * 40}ms` }}>
                        <button
                          type="button"
                          onClick={() => void openDetail(row.id)}
                          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', width: '100%' }}
                          aria-label={`Open outreach details for ${context?.founder.name ?? 'founder'}`}
                        >
                          <p style={{ fontWeight: 600, fontSize: 14 }}>{context?.founder.name ?? 'Founder'}</p>
                          {context?.startup ? <p style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>{context.startup.name}</p> : null}
                        </button>
                        <p className="muted-note" style={{ fontSize: 12, marginTop: 8 }}>
                          Last activity {relativeTime(row.last_activity_at)}
                        </p>
                        {row.notes ? (
                          <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 6 }}>{row.notes}</p>
                        ) : null}
                        <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                          {isNext && stage.nextLabel ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busyId === row.id}
                              onClick={() => void advance(row)}
                            >
                              {busyId === row.id ? <Loader2 className="spin" size={13} aria-hidden /> : <ArrowRight size={13} aria-hidden />}
                              {stage.nextLabel}
                            </button>
                          ) : null}
                          <Link className="btn btn-ghost btn-sm" to={`/founders/${row.founder_id}`}>
                            Research
                          </Link>
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>
      )}

      {detail ? (
        <section className="card" style={{ marginTop: 20 }} aria-label="Outreach details">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
            <div>
              <h2>
                {founderOf(detail.founder_id)?.founder.name ?? 'Founder'}
                {founderOf(detail.founder_id)?.startup ? (
                  <span style={{ color: 'var(--ink-secondary)', fontSize: 15 }}>
                    {' '}
                    · {founderOf(detail.founder_id)?.startup?.name}
                  </span>
                ) : null}
              </h2>
              <p className="muted-note" style={{ marginTop: 4 }}>
                <span className={`status-chip status-${detail.status}`}>{STAGES.find((s) => s.status === detail.status)?.label}</span>
                {'  '}First contacted {formatDateTime(detail.contacted_at)} · last activity {relativeTime(detail.last_activity_at)}
              </p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>
              Close details
            </button>
          </div>

          <div className="field" style={{ marginTop: 20 }}>
            <FieldLabel htmlFor="outreach-detail-notes">Notes</FieldLabel>
            <textarea
              id="outreach-detail-notes"
              className="input"
              rows={3}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="What was said, what to follow up on…"
            />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" disabled={busyId === detail.id} onClick={() => void saveNotes()}>
              Save notes
            </button>
            {detailNext ? (
              <button type="button" className="btn btn-primary" disabled={busyId === detail.id} onClick={() => void advance(detail)}>
                {busyId === detail.id ? <Loader2 className="spin" size={16} aria-hidden /> : <ArrowRight size={16} aria-hidden />}
                Move to {detailNext.label}
              </button>
            ) : (
              <span className="muted-note">This conversation is completed.</span>
            )}
          </div>

          <h3 className="section-label" style={{ fontFamily: 'inherit', marginTop: 28 }}>
            <History size={14} aria-hidden style={{ verticalAlign: -2, marginRight: 6 }} />
            Activity history
          </h3>
          {detail.activity_history && detail.activity_history.length > 0 ? (
            <ul className="timeline">
              {detail.activity_history.map((entry) => (
                <li key={entry.id}>
                  <p style={{ fontSize: 14 }}>
                    <strong>
                      {entry.from_status ? `${entry.from_status} → ${entry.to_status}` : `Started at ${entry.to_status}`}
                    </strong>{' '}
                    <span className="muted-note">· {formatDateTime(entry.created_at)}</span>
                  </p>
                  {entry.notes ? <p style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{entry.notes}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted-note">No history entries recorded.</p>
          )}
        </section>
      ) : null}
    </>
  );
}
