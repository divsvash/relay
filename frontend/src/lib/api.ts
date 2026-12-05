import type {
  CandidateProfile,
  Dashboard,
  DiscoverItem,
  DraftStatus,
  EmailDraft,
  FounderDetail,
  FounderListItem,
  Meeting,
  MeetingStatus,
  Outreach,
  OutreachStatus,
  PaginationMeta,
  ProfileUpdate,
  ResumeUploadResult,
} from './types.js';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface Envelope<T> {
  success: boolean;
  data: T;
  meta?: PaginationMeta;
}

interface ErrorEnvelope {
  success: false;
  error: { code: string; message: string; details?: unknown };
}

function skillsMessage(details: unknown): string | null {
  if (!details || !Array.isArray(details)) return null;
  const parts = details
    .filter((d): d is { path?: string; message?: string } => typeof d === 'object' && d !== null)
    .map((d) => (d.path ? `${d.path}: ${d.message ?? 'invalid'}` : (d.message ?? '')))
    .filter(Boolean);
  return parts.length > 0 ? parts.join('; ') : null;
}

export function describeError(err: unknown): { title: string; detail: string | null; code: string | null } {
  if (err instanceof ApiError) {
    const fromDetails = skillsMessage(err.details);
    const gaps = gapsFromDetails(err.details);
    return {
      title: err.message,
      detail: gaps ?? fromDetails,
      code: err.code,
    };
  }
  if (err instanceof Error) return { title: err.message, detail: null, code: null };
  return { title: 'Something went wrong', detail: null, code: null };
}

export function gapsFromDetails(details: unknown): string | null {
  if (!details || typeof details !== 'object') return null;
  const gaps = (details as { gaps?: unknown }).gaps;
  if (Array.isArray(gaps) && gaps.length > 0) {
    return `Missing evidence: ${gaps.filter((g): g is string => typeof g === 'string').join('; ')}`;
  }
  return null;
}

async function parseEnvelope<T>(res: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    throw new ApiError(res.status, 'INVALID_RESPONSE', `The server returned an unreadable response (HTTP ${res.status}).`);
  }
  if (!res.ok || (body as ErrorEnvelope)?.success === false) {
    const err = (body as ErrorEnvelope)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? `Request failed (HTTP ${res.status})`,
      err?.details,
    );
  }
  return (body as Envelope<T>).data;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the Relay server. Check that the backend is running.');
  }
  return parseEnvelope<T>(res);
}

async function requestWithMeta<T>(path: string): Promise<{ data: T; meta: PaginationMeta }> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, { headers: { 'Content-Type': 'application/json' } });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the Relay server. Check that the backend is running.');
  }
  const body = (await res.clone().json().catch(() => null)) as Envelope<T> | null;
  const data = await parseEnvelope<T>(res);
  return { data, meta: body?.meta ?? { page: 1, limit: 20, total: 0, total_pages: 0 } };
}

function qs(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

/** Fetches every page of a paginated list endpoint (limit capped at 100/page by the API). */
async function fetchAllPages<T>(buildPath: (page: number) => string): Promise<T[]> {
  const all: T[] = [];
  let page = 1;
  for (;;) {
    const { data, meta } = await requestWithMeta<T[]>(buildPath(page));
    all.push(...data);
    if (page >= meta.total_pages || data.length === 0) break;
    page += 1;
  }
  return all;
}

// ---- Profile ---------------------------------------------------------------

export function getProfile(): Promise<CandidateProfile> {
  return request<CandidateProfile>('/api/profile');
}

export function updateProfile(update: ProfileUpdate): Promise<CandidateProfile> {
  return request<CandidateProfile>('/api/profile', {
    method: 'PUT',
    body: JSON.stringify(update),
  });
}

export function uploadResume(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ResumeUploadResult> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE_URL}/api/profile/resume`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      onProgress?.(100);
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText) as unknown;
      } catch {
        reject(new ApiError(xhr.status, 'INVALID_RESPONSE', 'The server returned an unreadable response.'));
        return;
      }
      const envelope = body as Envelope<ResumeUploadResult> & ErrorEnvelope;
      if (xhr.status >= 200 && xhr.status < 300 && envelope.success) {
        resolve(envelope.data);
      } else {
        const err = envelope.error;
        reject(
          new ApiError(
            xhr.status,
            err?.code ?? 'UPLOAD_FAILED',
            err?.message ?? `Upload failed (HTTP ${xhr.status})`,
            err?.details,
          ),
        );
      }
    };
    xhr.onerror = () =>
      reject(new ApiError(0, 'NETWORK_ERROR', 'Could not reach the Relay server during upload.'));
    xhr.send(form);
  });
}

// ---- Dashboard -------------------------------------------------------------

export function getDashboard(): Promise<Dashboard> {
  return request<Dashboard>('/api/dashboard');
}

// ---- Discovery -------------------------------------------------------------

export interface DiscoverParams {
  search?: string;
  industry?: string;
  stage?: string;
  location?: string;
  minScore?: number;
  page?: number;
  limit?: number;
  sort?: 'relevance' | 'score' | 'name';
}

export function discover(params: DiscoverParams): Promise<{ data: DiscoverItem[]; meta: PaginationMeta }> {
  return requestWithMeta<DiscoverItem[]>(
    `/api/discover${qs({
      search: params.search,
      industry: params.industry,
      stage: params.stage,
      location: params.location,
      min_score: params.minScore && params.minScore > 0 ? params.minScore : undefined,
      page: params.page,
      limit: params.limit,
      sort: params.sort,
    })}`,
  );
}

export function getFounders(): Promise<FounderListItem[]> {
  return fetchAllPages<FounderListItem>((page) => `/api/founders${qs({ page, limit: 100 })}`);
}

export function getFounder(id: string): Promise<FounderDetail> {
  return request<FounderDetail>(`/api/founders/${encodeURIComponent(id)}`);
}

// ---- Drafts ----------------------------------------------------------------

export function getDrafts(): Promise<EmailDraft[]> {
  return fetchAllPages<EmailDraft>((page) => `/api/drafts${qs({ page, limit: 100 })}`);
}

export function getDraft(id: string): Promise<EmailDraft> {
  return request<EmailDraft>(`/api/drafts/${encodeURIComponent(id)}`);
}

export function generateDraft(founderId: string, candidateProfileId: string): Promise<EmailDraft> {
  return request<EmailDraft>('/api/drafts/generate', {
    method: 'POST',
    body: JSON.stringify({ founder_id: founderId, candidate_profile_id: candidateProfileId }),
  });
}

export function patchDraft(
  id: string,
  patch: { subject?: string; body?: string; status?: DraftStatus },
): Promise<EmailDraft> {
  return request<EmailDraft>(`/api/drafts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

/** Test-send only. The backend decides the recipient (server TEST_EMAIL); the UI never supplies a founder address. */
export function testSendDraft(id: string): Promise<EmailDraft> {
  return request<EmailDraft>(`/api/drafts/${encodeURIComponent(id)}/test-send`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

// ---- Outreach --------------------------------------------------------------

export function getOutreach(): Promise<Outreach[]> {
  return fetchAllPages<Outreach>((page) => `/api/outreach${qs({ page, limit: 100 })}`);
}

export function getOutreachById(id: string): Promise<Outreach> {
  return request<Outreach>(`/api/outreach/${encodeURIComponent(id)}`);
}

export function createOutreach(input: {
  founder_id: string;
  startup_id?: string;
  draft_id?: string;
  notes?: string;
}): Promise<Outreach> {
  return request<Outreach>('/api/outreach', { method: 'POST', body: JSON.stringify(input) });
}

export function patchOutreach(
  id: string,
  patch: { status?: OutreachStatus; notes?: string },
): Promise<Outreach> {
  return request<Outreach>(`/api/outreach/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

// ---- Meetings --------------------------------------------------------------

export function getMeetings(): Promise<Meeting[]> {
  return fetchAllPages<Meeting>((page) => `/api/meetings${qs({ page, limit: 100 })}`);
}

export function createMeeting(input: {
  outreach_id: string;
  title: string;
  scheduled_at: string;
  meeting_url?: string;
  notes?: string;
}): Promise<Meeting> {
  return request<Meeting>('/api/meetings', { method: 'POST', body: JSON.stringify(input) });
}

export function patchMeeting(
  id: string,
  patch: {
    title?: string;
    scheduled_at?: string;
    meeting_url?: string | null;
    notes?: string;
    status?: MeetingStatus;
  },
): Promise<Meeting> {
  return request<Meeting>(`/api/meetings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}
