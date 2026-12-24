import type { QmsJobPosting } from '../types/audit';
import { buildApiUrl } from './apiBase';

async function apiJson<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(buildApiUrl(url), {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  let data: any = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { ok: res.ok, status: res.status, data };
}

export function isSafeExternalHref(raw: string): boolean {
  try {
    const u = new URL((raw || '').trim());
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export async function fetchPublishedJobs(): Promise<QmsJobPosting[]> {
  const { ok, data } = await apiJson('/api/jobs');
  return ok && data.success && Array.isArray(data.jobs) ? data.jobs : [];
}

export async function fetchAdminJobs(): Promise<{
  success: boolean;
  jobs: QmsJobPosting[];
  error?: string;
}> {
  const { ok, data } = await apiJson('/api/super-admin/jobs');
  if (ok && data.success) {
    return { success: true, jobs: Array.isArray(data.jobs) ? data.jobs : [] };
  }
  return { success: false, jobs: [], error: data.error || 'Could not load job postings.' };
}

export interface JobFormInput {
  title: string;
  companyName: string;
  location: string;
  department: string;
  experience: string;
  salary?: string;
  deadline: string;
  description: string;
  applyUrl: string;
  status: 'draft' | 'published';
}

export async function createJobApi(payload: JobFormInput): Promise<{
  success: boolean;
  job?: QmsJobPosting;
  error?: string;
}> {
  const { ok, data } = await apiJson('/api/super-admin/jobs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return { success: ok && !!data.success, job: data.job, error: data.error };
}

export async function updateJobApi(id: string, payload: Partial<JobFormInput>): Promise<{
  success: boolean;
  job?: QmsJobPosting;
  error?: string;
}> {
  const { ok, data } = await apiJson(`/api/super-admin/jobs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return { success: ok && !!data.success, job: data.job, error: data.error };
}

export async function setJobStatusApi(
  id: string,
  status: 'draft' | 'published'
): Promise<{
  success: boolean;
  job?: QmsJobPosting;
  error?: string;
}> {
  const { ok, data } = await apiJson(`/api/super-admin/jobs/${encodeURIComponent(id)}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
  return { success: ok && !!data.success, job: data.job, error: data.error };
}

export async function deleteJobApi(id: string): Promise<{
  success: boolean;
  error?: string;
}> {
  const { ok, data } = await apiJson(`/api/super-admin/jobs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return { success: ok && !!data.success, error: data.error };
}
