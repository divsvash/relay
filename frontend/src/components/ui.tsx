import { AlertTriangle, CheckCircle2, ChevronDown, ExternalLink, Loader2, X } from 'lucide-react';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DIMENSION_LABELS, DIMENSION_ORDER, scoreLabel } from '../lib/format.js';
import type { DimensionName, EvidenceReference, MatchResult, Source } from '../lib/types.js';

export function PageHeader(props: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{props.title}</h1>
        {props.description ? <p className="page-description">{props.description}</p> : null}
      </div>
      {props.actions ? <div className="page-actions">{props.actions}</div> : null}
    </header>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="state-block" role="status">
      <Loader2 className="spin" size={18} aria-hidden />
      <span>{label}…</span>
    </div>
  );
}

export function ErrorState(props: { title: string; detail?: string | null; onRetry?: () => void }) {
  return (
    <div className="state-block state-error" role="alert">
      <AlertTriangle size={18} aria-hidden />
      <div>
        <p className="state-title">{props.title}</p>
        {props.detail ? <p className="state-detail">{props.detail}</p> : null}
      </div>
      {props.onRetry ? (
        <button type="button" className="btn btn-secondary" onClick={props.onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState(props: {
  title: string;
  detail?: string;
  actionLabel?: string;
  actionTo?: string;
}) {
  return (
    <div className="empty-state">
      <p className="empty-title">{props.title}</p>
      {props.detail ? <p className="empty-detail">{props.detail}</p> : null}
      {props.actionLabel && props.actionTo ? (
        <Link className="btn btn-secondary" to={props.actionTo}>
          {props.actionLabel}
        </Link>
      ) : null}
    </div>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return <span className="chip">{children}</span>;
}

/** Score with its evidence-coverage meter always adjacent — Relay's transparency signature. */
export function ScoreDisplay(props: { match: MatchResult | null; size?: 'md' | 'lg' }) {
  if (!props.match) {
    return (
      <div className="score-display">
        <span className="score-none">No match score yet</span>
        <span className="score-note">
          <Link to="/profile">Add your profile</Link> to see relevance
        </span>
      </div>
    );
  }
  const { overall_score: score, coverage_percent: coverage } = props.match;
  const availableCount = DIMENSION_ORDER.filter(
    (d) => props.match?.score_breakdown.dimensions[d].available,
  ).length;
  return (
    <div className={`score-display ${props.size === 'lg' ? 'score-display-lg' : ''}`}>
      <div className="score-main">
        <span className="score-value">{Math.round(score)}</span>
        <span className="score-label">{scoreLabel(score)}</span>
      </div>
      <div className="coverage" title={`Scored on ${availableCount} of 5 dimensions`}>
        <div className="coverage-track" aria-hidden>
          <div className="coverage-fill" style={{ width: `${Math.min(100, coverage)}%` }} />
        </div>
        <span className="coverage-text">
          {Math.round(coverage)}% evidence coverage{coverage < 70 ? ' — limited data' : ''}
        </span>
      </div>
    </div>
  );
}

export function DimensionBars({ match }: { match: MatchResult }) {
  return (
    <ul className="dimension-list">
      {DIMENSION_ORDER.map((name: DimensionName) => {
        const dim = match.score_breakdown.dimensions[name];
        return (
          <li key={name} className="dimension-row">
            <div className="dimension-head">
              <span className="dimension-name">{DIMENSION_LABELS[name]}</span>
              <span className="dimension-score">
                {dim.available && dim.score !== null ? `${Math.round(dim.score)}` : 'No evidence'}
              </span>
            </div>
            <div className="dimension-track" aria-hidden>
              <div
                className={`dimension-fill ${dim.available ? '' : 'dimension-fill-none'}`}
                style={{ width: dim.available && dim.score !== null ? `${dim.score}%` : '0%' }}
              />
            </div>
            <p className="dimension-summary">{dim.summary}</p>
            {dim.matched.length > 0 ? (
              <p className="dimension-matched">
                {dim.matched.map((m) => (
                  <Chip key={m}>{m}</Chip>
                ))}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function SourceList(props: { sources: Source[]; heading?: string }) {
  if (props.sources.length === 0) {
    return (
      <p className="muted-note">No source links recorded for this record in the research dataset.</p>
    );
  }
  return (
    <div>
      {props.heading ? <h3 className="section-label">{props.heading}</h3> : null}
      <ul className="source-list">
        {props.sources.map((source) => (
          <li key={source.id}>
            <a href={source.url} target="_blank" rel="noreferrer">
              <span className="source-title">{source.title ?? source.url}</span>
              <ExternalLink size={14} aria-hidden />
            </a>
            <span className="source-meta">
              {[source.publisher, source.source_type !== 'webpage' ? source.source_type : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EvidenceList({ evidence }: { evidence: EvidenceReference[] }) {
  const withUrls = evidence.filter((e) => e.url);
  const shown = (withUrls.length > 0 ? withUrls : evidence).slice(0, 8);
  if (shown.length === 0) return null;
  return (
    <ul className="evidence-list">
      {shown.map((item, i) => (
        <li key={`${item.kind}-${item.field}-${i}`}>
          {item.url ? (
            <a href={item.url} target="_blank" rel="noreferrer">
              {item.value} <ExternalLink size={12} aria-hidden />
            </a>
          ) : (
            <span>{item.value}</span>
          )}
          <span className="evidence-field">
            {item.kind} · {item.field}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function FieldLabel(props: { htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field-label" htmlFor={props.htmlFor}>
      {props.children}
      {props.hint ? <span className="field-hint">{props.hint}</span> : null}
    </label>
  );
}

// ---- Toasts -----------------------------------------------------------------

interface ToastItem {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

const ToastContext = createContext<{ push: (text: string, kind?: 'success' | 'error') => void }>({
  push: () => undefined,
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const push = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    const id = nextId.current++;
    setToasts((prev) => [...prev.slice(-2), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
            {toast.kind === 'success' ? (
              <CheckCircle2 size={16} aria-hidden style={{ flex: 'none' }} />
            ) : (
              <AlertTriangle size={16} aria-hidden style={{ flex: 'none' }} />
            )}
            <span>{toast.text}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(toast.id)}
            >
              <X size={14} aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---- Skeletons ---------------------------------------------------------------

export function Skeleton({ width, height, style }: { width?: string | number; height?: number; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ width, height, ...style }} aria-hidden />;
}

export function ResultCardSkeleton() {
  return (
    <div className="result-card skeleton-card" aria-hidden>
      <div>
        <Skeleton width="38%" height={22} />
        <Skeleton width="58%" height={14} style={{ marginTop: 10 }} />
        <Skeleton width="82%" height={14} style={{ marginTop: 8 }} />
        <Skeleton width="64%" height={14} style={{ marginTop: 8 }} />
        <div style={{ display: 'flex', gap: 6, marginTop: 14 }}>
          <Skeleton width={72} height={22} />
          <Skeleton width={88} height={22} />
          <Skeleton width={64} height={22} />
        </div>
      </div>
      <div>
        <Skeleton width={120} height={36} />
        <Skeleton width={148} height={12} style={{ marginTop: 10 }} />
      </div>
    </div>
  );
}

// ---- Expandable section -------------------------------------------------------

export function ExpandableSection(props: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  return (
    <div className="expandable">
      <button
        type="button"
        className="expandable-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{props.title}</span>
        <ChevronDown size={16} aria-hidden className={`expandable-chevron${open ? ' open' : ''}`} />
      </button>
      <div className={`expandable-body${open ? ' open' : ''}`}>
        <div className="expandable-inner">{props.children}</div>
      </div>
    </div>
  );
}

// ---- Confidence indicator -------------------------------------------------------

export function ConfidenceMark(props: { confidence: 'high' | 'medium' | 'low'; requiresConfirmation?: boolean }) {
  if (props.confidence === 'high' && !props.requiresConfirmation) {
    return <span className="confidence-note">High confidence</span>;
  }
  if (props.confidence === 'medium' && !props.requiresConfirmation) {
    return <span className="confidence-note">Medium confidence</span>;
  }
  return (
    <span className="confidence-flag">
      <span className="confidence-dot" aria-hidden />
      Needs review
    </span>
  );
}
