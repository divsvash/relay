import { BookOpenCheck, MapPin, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Chip, EmptyState, ErrorState, FieldLabel, PageHeader, ResultCardSkeleton, ScoreDisplay } from '../components/ui.js';
import { describeError, discover, getFounders } from '../lib/api.js';
import { DIMENSION_ORDER } from '../lib/format.js';
import type { FounderListItem, PaginationMeta } from '../lib/types.js';
import type { DiscoverItem } from '../lib/types.js';

const PAGE_SIZE = 10;

function uniqueSorted(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))].sort((a, b) =>
    a.localeCompare(b),
  );
}

function locationsOf(item: FounderListItem): string[] {
  return [
    ...(item.startup?.locations ?? []),
    ...(item.startup?.headquarters ? [item.startup.headquarters] : []),
    ...(item.founder.location ? [item.founder.location] : []),
  ];
}

export function DiscoverPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('search') ?? '';
  const industry = searchParams.get('industry') ?? '';
  const stage = searchParams.get('stage') ?? '';
  const location = searchParams.get('location') ?? '';
  const minScore = Number(searchParams.get('min_score') ?? '0') || 0;
  const sort = searchParams.get('sort') === 'name' ? 'name' : 'relevance';
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const [items, setItems] = useState<DiscoverItem[] | null>(null);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const [allFounders, setAllFounders] = useState<FounderListItem[]>([]);
  const [searchInput, setSearchInput] = useState(search);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    discover({ search, industry, stage, location, minScore, sort, page, limit: PAGE_SIZE })
      .then((result) => {
        if (cancelled) return;
        setItems(result.data);
        setMeta(result.meta);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const described = describeError(err);
        setError(described.detail ? `${described.title} ${described.detail}` : described.title);
        setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [search, industry, stage, location, minScore, sort, page, retryKey]);

  useEffect(() => {
    let cancelled = false;
    getFounders()
      .then((rows) => {
        if (!cancelled) setAllFounders(rows);
      })
      .catch(() => {
        if (!cancelled) setAllFounders([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const industries = useMemo(
    () => uniqueSorted(allFounders.map((f) => f.startup?.industry)),
    [allFounders],
  );
  const stages = useMemo(() => uniqueSorted(allFounders.map((f) => f.startup?.stage)), [allFounders]);
  const locations = useMemo(
    () => uniqueSorted(allFounders.flatMap((f) => locationsOf(f))),
    [allFounders],
  );

  const updateParams = (patch: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === '') next.delete(key);
      else next.set(key, String(value));
    }
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearchParams({}, { replace: true });
  };
  const hasFilters = Boolean(search || industry || stage || location || minScore > 0);

  return (
    <>
      <PageHeader
        title="Discover founders"
        description="Ranked by relevance to your profile, with the evidence behind every score. Gaps in the research data reduce coverage — they never inflate a match."
      />

      <form
        className="filter-bar"
        onSubmit={(e) => {
          e.preventDefault();
          updateParams({ search: searchInput.trim() || undefined });
        }}
        role="search"
        aria-label="Filter founders"
      >
        <div className="field">
          <FieldLabel htmlFor="discover-search">Search</FieldLabel>
          <input
            id="discover-search"
            className="input"
            placeholder="Founder, startup, skill, place…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <div className="field">
          <FieldLabel htmlFor="discover-industry">Industry</FieldLabel>
          <select
            id="discover-industry"
            className="input"
            value={industry}
            onChange={(e) => updateParams({ industry: e.target.value || undefined })}
          >
            <option value="">All industries</option>
            {industries.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <FieldLabel htmlFor="discover-stage">Stage</FieldLabel>
          <select
            id="discover-stage"
            className="input"
            value={stage}
            onChange={(e) => updateParams({ stage: e.target.value || undefined })}
          >
            <option value="">All stages</option>
            {stages.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <FieldLabel htmlFor="discover-location">Location</FieldLabel>
          <select
            id="discover-location"
            className="input"
            value={location}
            onChange={(e) => updateParams({ location: e.target.value || undefined })}
          >
            <option value="">All locations</option>
            {locations.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <FieldLabel htmlFor="discover-min-score" hint="0 = any score">
            Minimum score
          </FieldLabel>
          <select
            id="discover-min-score"
            className="input"
            value={String(minScore)}
            onChange={(e) => updateParams({ min_score: Number(e.target.value) || undefined })}
          >
            <option value="0">Any score</option>
            <option value="40">40+</option>
            <option value="60">60+</option>
            <option value="70">70+</option>
            <option value="80">80+</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="btn btn-primary">
            <Search size={16} aria-hidden /> Search
          </button>
          {hasFilters ? (
            <button type="button" className="btn btn-secondary" onClick={clearFilters}>
              <X size={16} aria-hidden /> Clear
            </button>
          ) : null}
        </div>
      </form>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <p className="results-meta" style={{ marginBottom: 0 }} aria-live="polite">
          {loading
            ? 'Searching the research dataset…'
            : `${meta?.total ?? items?.length ?? 0} founder${(meta?.total ?? 0) === 1 ? '' : 's'} found`}
        </p>
        <div className="field" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <label htmlFor="discover-sort" style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
            Sort
          </label>
          <select
            id="discover-sort"
            className="input"
            style={{ width: 'auto', minHeight: 32 }}
            value={sort}
            onChange={(e) => updateParams({ sort: e.target.value === 'name' ? 'name' : undefined })}
          >
            <option value="relevance">Relevance</option>
            <option value="name">Name</option>
          </select>
        </div>
      </div>

      {error ? (
        <ErrorState title="Could not load founders" detail={error} onRetry={() => setRetryKey((k) => k + 1)} />
      ) : loading ? (
        <div className="result-list" aria-label="Loading founders">
          <ResultCardSkeleton />
          <ResultCardSkeleton />
          <ResultCardSkeleton />
          <span className="visually-hidden" role="status">Loading founders…</span>
        </div>
      ) : !items || items.length === 0 ? (
        <EmptyState
          title="No founders match these filters"
          detail={
            hasFilters
              ? 'Try widening the filters — a lower minimum score or a different industry may surface relevant people.'
              : 'The research dataset has no founders to show yet, or your filters exclude everyone. Check back after the next dataset import.'
          }
          actionLabel={hasFilters ? 'Clear filters' : undefined}
          actionTo={hasFilters ? '/discover' : undefined}
        />
      ) : (
        <>
          <div className="result-list">
            {items.map((item, i) => (
              <ResultCard key={item.founder.id} item={item} index={i} />
            ))}
          </div>
          {meta && meta.total_pages > 1 ? (
            <nav className="pagination" aria-label="Discovery pages">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => updateParams({ page: page - 1 })}
              >
                Previous
              </button>
              <span className="pagination-info">
                Page {meta.page} of {meta.total_pages}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page >= meta.total_pages}
                onClick={() => updateParams({ page: page + 1 })}
              >
                Next
              </button>
            </nav>
          ) : null}
        </>
      )}
    </>
  );
}

function ResultCard({ item, index }: { item: DiscoverItem; index: number }) {
  const { founder, startup, match, sources } = item;
  const locationText = [startup?.headquarters, ...(startup?.locations ?? [])].filter(Boolean).join(' · ');
  const topReason = match?.match_reasons[0];
  const availableDims = match
    ? DIMENSION_ORDER.filter((d) => match.score_breakdown.dimensions[d].available).length
    : 0;

  return (
    <article className="result-card card-enter" style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}>
      <div>
        <Link className="result-name" to={`/founders/${founder.id}`}>
          {founder.name}
        </Link>
        {founder.designation ? <p className="result-role">{founder.designation}</p> : null}
        {startup ? (
          <>
            <p className="result-startup">{startup.name}</p>
            {startup.description ? <p className="result-description">{startup.description}</p> : null}
          </>
        ) : (
          <p className="result-startup muted-note">No startup linked in the research data</p>
        )}
        <div className="result-chips">
          {startup?.industry ? <Chip>{startup.industry}</Chip> : null}
          {startup?.stage ? <Chip>{startup.stage}</Chip> : null}
          {locationText ? (
            <Chip>
              <MapPin size={12} aria-hidden /> {locationText}
            </Chip>
          ) : null}
          {founder.skills.slice(0, 3).map((skill) => (
            <Chip key={skill}>{skill}</Chip>
          ))}
        </div>
        {topReason ? <p className="result-reason">{topReason}</p> : null}
        {match && match.coverage_percent < 70 ? (
          <p className="result-evidence-note">
            Limited evidence: scored on {availableDims} of 5 dimensions ({Math.round(match.coverage_percent)}% coverage). Treat the score with caution.
          </p>
        ) : null}
        <p className="result-evidence-note">
          <BookOpenCheck size={14} aria-hidden />
          {sources.length > 0 ? (
            <>
              {sources.length} source{sources.length === 1 ? '' : 's'} on record
            </>
          ) : (
            'No source links recorded'
          )}
        </p>
      </div>
      <ScoreDisplay match={match} />
    </article>
  );
}
