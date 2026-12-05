import { Check, Loader2, Save, Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorState, EvidenceList, FieldLabel, Loading, PageHeader, useToast } from '../components/ui.js';
import { describeError, getDrafts, getFounders, patchDraft, testSendDraft } from '../lib/api.js';
import { relativeTime } from '../lib/format.js';
import type { DraftStatus, EmailDraft, FounderListItem } from '../lib/types.js';

const WORKFLOW: Array<{ status: DraftStatus; label: string }> = [
  { status: 'generated', label: 'Generated' },
  { status: 'edited', label: 'Edited' },
  { status: 'approved', label: 'Approved' },
  { status: 'test_sent', label: 'Test sent' },
];

type TestSendResult = EmailDraft & { sent_to?: string; test_only?: boolean };

export function DraftsPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('draft');

  const [drafts, setDrafts] = useState<EmailDraft[] | null>(null);
  const [founders, setFounders] = useState<FounderListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmingSend, setConfirmingSend] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [draftList, founderList] = await Promise.all([
        getDrafts(),
        getFounders().catch(() => [] as FounderListItem[]),
      ]);
      setDrafts(draftList);
      setFounders(founderList);
    } catch (err) {
      const described = describeError(err);
      setError(described.detail ? `${described.title} ${described.detail}` : described.title);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, retryKey]);

  const selected = useMemo(
    () => drafts?.find((d) => d.id === selectedId) ?? drafts?.[0] ?? null,
    [drafts, selectedId],
  );

  useEffect(() => {
    if (selected) {
      setSubject(selected.subject);
      setBody(selected.body);
      setConfirmingSend(false);
    }
  }, [selected?.id, selected?.subject, selected?.body]); // eslint-disable-line react-hooks/exhaustive-deps

  const founderOf = (draft: EmailDraft): FounderListItem | undefined =>
    founders.find((f) => f.founder.id === draft.founder_id);

  const dirty = Boolean(selected && (subject !== selected.subject || body !== selected.body));

  async function refreshDraft(updated: EmailDraft) {
    setDrafts((prev) => (prev ? prev.map((d) => (d.id === updated.id ? updated : d)) : prev));
  }

  async function handleSave(): Promise<EmailDraft | null> {
    if (!selected) return null;
    setSaving(true);
    setBanner(null);
    try {
      const updated = await patchDraft(selected.id, { subject, body });
      await refreshDraft(updated);
      setBanner({ kind: 'success', text: 'Draft saved.' });
      toast.push('Draft saved');
      return updated;
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.detail ? `${described.title} ${described.detail}` : described.title });
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!selected) return;
    setApproving(true);
    setBanner(null);
    try {
      let current = selected;
      if (dirty) {
        const savedDraft = await patchDraft(selected.id, { subject, body });
        current = savedDraft;
      }
      const approved = await patchDraft(current.id, { status: 'approved' });
      await refreshDraft(approved);
      setBanner({ kind: 'success', text: 'Draft approved. You can now use the restricted test-send.' });
      toast.push('Draft approved');
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.detail ? `${described.title} ${described.detail}` : described.title });
    } finally {
      setApproving(false);
    }
  }

  async function handleTestSend() {
    if (!selected) return;
    setSending(true);
    setBanner(null);
    try {
      const result = (await testSendDraft(selected.id)) as TestSendResult;
      await refreshDraft(result);
      setConfirmingSend(false);
      setBanner({
        kind: 'success',
        text: result.sent_to
          ? `Test email sent to ${result.sent_to} (the server-configured test recipient). No email was sent to the founder.`
          : 'Test email sent to the server-configured test recipient. No email was sent to the founder.',
      });
      toast.push('Test email sent to the configured test recipient');
    } catch (err) {
      const described = describeError(err);
      setBanner({ kind: 'error', text: described.detail ? `${described.title} ${described.detail}` : described.title });
    } finally {
      setSending(false);
    }
  }

  if (error) {
    return (
      <>
        <PageHeader title="Drafts" />
        <ErrorState title="Could not load drafts" detail={error} onRetry={() => setRetryKey((k) => k + 1)} />
      </>
    );
  }
  if (!drafts) {
    return (
      <>
        <PageHeader title="Drafts" />
        <Loading label="Loading drafts" />
      </>
    );
  }

  const stepIndex = selected ? WORKFLOW.findIndex((s) => s.status === selected.status) : -1;

  return (
    <>
      <PageHeader
        title="Drafts"
        description="Review and refine evidence-grounded outreach before it goes anywhere. Test-send is locked to the server-configured test recipient."
      />

      {banner ? (
        <div className={`banner ${banner.kind === 'success' ? 'banner-success' : 'banner-error'}`} role={banner.kind === 'error' ? 'alert' : 'status'}>
          {banner.text}
        </div>
      ) : null}

      {drafts.length === 0 ? (
        <EmptyState
          title="No drafts yet"
          detail="Generate a draft from a founder's page. Relay will only write what stored evidence supports — if evidence is thin, generation will explain what is missing instead of inventing copy."
          actionLabel="Discover founders"
          actionTo="/discover"
        />
      ) : (
        <div className="drafts-layout">
          <nav aria-label="Your drafts">
            <div className="draft-list">
              {drafts.map((draft) => {
                const context = founderOf(draft);
                const isSelected = selected?.id === draft.id;
                return (
                  <button
                    key={draft.id}
                    type="button"
                    className={`draft-list-item${isSelected ? ' selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => setSearchParams({ draft: draft.id })}
                  >
                    <span className={`status-chip status-${draft.status}`} style={{ marginBottom: 8 }}>
                      {WORKFLOW.find((s) => s.status === draft.status)?.label ?? draft.status}
                    </span>
                    <span className="draft-list-subject">{draft.subject || '(no subject)'}</span>
                    <span className="draft-list-meta">
                      {context?.founder.name ?? 'Founder'}
                      {context?.startup ? ` · ${context.startup.name}` : ''}
                      {' · '}
                      {relativeTime(draft.updated_at)}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>

          {selected ? (
            <section className="card" aria-label="Draft editor">
              <div className="workflow-steps" aria-label={`Draft status: ${selected.status}`}>
                {WORKFLOW.map((step, i) => (
                  <span key={step.status} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span className={i === stepIndex ? 'current' : undefined}>{step.label}</span>
                    {i < WORKFLOW.length - 1 ? <span className="workflow-arrow" aria-hidden>→</span> : null}
                  </span>
                ))}
              </div>

              <p className="muted-note" style={{ marginBottom: 20 }}>
                For{' '}
                <strong style={{ color: 'var(--ink)' }}>
                  {founderOf(selected)?.founder.name ?? 'this founder'}
                </strong>
                {founderOf(selected)?.startup ? ` at ${founderOf(selected)?.startup?.name}` : ''}
                {' · '}
                <Link to={`/founders/${selected.founder_id}`}>View founder research</Link>
              </p>

              <div className="field">
                <FieldLabel htmlFor="draft-subject">Subject</FieldLabel>
                <input
                  id="draft-subject"
                  className="input"
                  value={subject}
                  disabled={selected.status === 'test_sent'}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>
              <div className="field">
                <FieldLabel htmlFor="draft-body" hint="Edit freely — saving an approved draft returns it to Edited for re-approval">
                  Email body
                </FieldLabel>
                <textarea
                  id="draft-body"
                  className="input editor-body"
                  value={body}
                  disabled={selected.status === 'test_sent'}
                  onChange={(e) => setBody(e.target.value)}
                />
              </div>

              {selected.personalization_evidence.length > 0 ? (
                <div style={{ marginBottom: 20 }}>
                  <h3 className="section-label" style={{ fontFamily: 'inherit' }}>Evidence behind this draft</h3>
                  <EvidenceList evidence={selected.personalization_evidence} />
                </div>
              ) : null}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving || !dirty || selected.status === 'test_sent'}
                  onClick={() => void handleSave()}
                >
                  {saving ? <Loader2 className="spin" size={16} aria-hidden /> : <Save size={16} aria-hidden />}
                  Save changes
                </button>
                {selected.status === 'generated' || selected.status === 'edited' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={approving}
                    onClick={() => void handleApprove()}
                  >
                    {approving ? <Loader2 className="spin" size={16} aria-hidden /> : <Check size={16} aria-hidden />}
                    Approve draft
                  </button>
                ) : null}
                {(selected.status === 'approved' || selected.status === 'test_sent') && !confirmingSend ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={sending}
                    onClick={() => setConfirmingSend(true)}
                  >
                    <Send size={16} aria-hidden />
                    {selected.status === 'test_sent' ? 'Send test email again' : 'Send test email'}
                  </button>
                ) : null}
                {confirmingSend ? (
                  <TestSendModal
                    sending={sending}
                    onConfirm={() => void handleTestSend()}
                    onCancel={() => setConfirmingSend(false)}
                  />
                ) : null}
                <span className="muted-note" aria-live="polite">
                  {saving ? 'Saving…' : dirty ? 'Unsaved changes' : `Saved ${relativeTime(selected.updated_at)}`}
                </span>
              </div>
              {selected.status === 'test_sent' ? (
                <p className="muted-note" style={{ marginTop: 14 }}>
                  This draft has been test-sent. Editing is locked; generate a new draft from the founder page to revise the copy.
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}

function TestSendModal(props: { sending: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !props.sending) props.onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !props.sending) props.onCancel();
      }}
    >
      <div className="modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="test-send-title">
        <h2 id="test-send-title" style={{ fontSize: 20, marginBottom: 10 }}>Send a test email?</h2>
        <p style={{ color: 'var(--ink-secondary)', fontSize: 14, marginBottom: 8 }}>
          This sends the draft to the <strong>server-configured test recipient only</strong>.
          The founder will not receive anything, and Relay cannot send to real founders.
        </p>
        <p style={{ color: 'var(--ink-muted)', fontSize: 13, marginBottom: 20 }}>
          If SMTP is not configured, the server will refuse and your draft stays approved.
        </p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost" disabled={props.sending} onClick={props.onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={props.sending} onClick={props.onConfirm}>
            {props.sending ? <Loader2 className="spin" size={16} aria-hidden /> : <Send size={16} aria-hidden />}
            Send test email
          </button>
        </div>
      </div>
    </div>
  );
}
