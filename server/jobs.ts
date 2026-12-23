import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface QmsJobRecord {
  id: string;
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
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

const DATA_DIR = path.resolve('data');
const JOBS_FILE = path.join(DATA_DIR, 'qmsJobs.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadJobs(): QmsJobRecord[] {
  ensureDataDir();
  try {
    if (!fs.existsSync(JOBS_FILE)) return [];
    const raw = fs.readFileSync(JOBS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveJobs(jobs: QmsJobRecord[]) {
  ensureDataDir();
  fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs, null, 2), 'utf8');
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Validates that an application link uses a safe scheme (https:, http:, or mailto:).
 * Blocks javascript:, data:, vbscript:, and malformed URLs.
 */
export function isValidApplyUrl(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return false;
  if (trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function isValidDeadline(raw: string): boolean {
  if (!raw) return false;
  const isoMatch = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  if (!isoMatch) return false;
  const d = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(d.getTime());
}

export function listPublishedJobs(): QmsJobRecord[] {
  return loadJobs()
    .filter((j) => j.status === 'published')
    .sort((a, b) => (b.publishedAt || b.updatedAt).localeCompare(a.publishedAt || a.updatedAt));
}

export function listAllJobs(): QmsJobRecord[] {
  return loadJobs().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export interface JobInputPayload {
  title?: unknown;
  companyName?: unknown;
  location?: unknown;
  department?: unknown;
  experience?: unknown;
  salary?: unknown;
  deadline?: unknown;
  description?: unknown;
  applyUrl?: unknown;
  status?: unknown;
}

export function validateJobPayload(input: JobInputPayload, requireAll = true): {
  ok: boolean;
  error?: string;
  data?: {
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
  };
} {
  const title = sanitizeText(input.title, 140);
  const companyName = sanitizeText(input.companyName, 140);
  const location = sanitizeText(input.location, 120);
  const department = sanitizeText(input.department, 100);
  const experience = sanitizeText(input.experience, 80);
  const salary = sanitizeText(input.salary, 80);
  const deadline = sanitizeText(input.deadline, 20);
  const description = sanitizeText(input.description, 5000);
  const applyUrl = sanitizeText(input.applyUrl, 500);
  const status: 'draft' | 'published' =
    input.status === 'published' ? 'published' : 'draft';

  if (requireAll) {
    if (!title || title.length < 3) return { ok: false, error: 'Job title is required (min 3 characters).' };
    if (!companyName) return { ok: false, error: 'Factory / Company name is required.' };
    if (!location) return { ok: false, error: 'Location is required.' };
    if (!department) return { ok: false, error: 'Department is required.' };
    if (!experience) return { ok: false, error: 'Experience requirement is required.' };
    if (!isValidDeadline(deadline)) return { ok: false, error: 'Application deadline must be a valid YYYY-MM-DD date.' };
    if (!description || description.length < 10) return { ok: false, error: 'Job description is required (min 10 characters).' };
    if (!isValidApplyUrl(applyUrl)) return { ok: false, error: 'Application link must start with https://, http://, or mailto:.' };
  }

  return {
    ok: true,
    data: {
      title,
      companyName,
      location,
      department,
      experience,
      salary: salary || undefined,
      deadline,
      description,
      applyUrl,
      status,
    },
  };
}

export function createJobPosting(
  data: NonNullable<ReturnType<typeof validateJobPayload>['data']>,
  actor: { id: string; fullName: string }
): QmsJobRecord {
  const jobs = loadJobs();
  const now = new Date().toISOString();
  const record: QmsJobRecord = {
    id: `job-${crypto.randomBytes(6).toString('hex')}`,
    ...data,
    createdBy: actor.id,
    createdByName: actor.fullName,
    createdAt: now,
    updatedAt: now,
    publishedAt: data.status === 'published' ? now : undefined,
  };
  jobs.unshift(record);
  saveJobs(jobs);
  return record;
}

export function updateJobPosting(
  id: string,
  input: JobInputPayload
): { ok: boolean; error?: string; job?: QmsJobRecord } {
  const jobs = loadJobs();
  const idx = jobs.findIndex((j) => j.id === id);
  if (idx === -1) return { ok: false, error: 'Job posting not found.' };

  const current = jobs[idx];
  const merged: JobInputPayload = {
    title: input.title !== undefined ? input.title : current.title,
    companyName: input.companyName !== undefined ? input.companyName : current.companyName,
    location: input.location !== undefined ? input.location : current.location,
    department: input.department !== undefined ? input.department : current.department,
    experience: input.experience !== undefined ? input.experience : current.experience,
    salary: input.salary !== undefined ? input.salary : (current.salary || ''),
    deadline: input.deadline !== undefined ? input.deadline : current.deadline,
    description: input.description !== undefined ? input.description : current.description,
    applyUrl: input.applyUrl !== undefined ? input.applyUrl : current.applyUrl,
    status: input.status !== undefined ? input.status : current.status,
  };

  const validated = validateJobPayload(merged, true);
  if (!validated.ok || !validated.data) {
    return { ok: false, error: validated.error || 'Invalid job posting data.' };
  }

  const now = new Date().toISOString();
  const updated: QmsJobRecord = {
    ...current,
    ...validated.data,
    updatedAt: now,
    publishedAt:
      validated.data.status === 'published'
        ? current.publishedAt || now
        : undefined,
  };
  jobs[idx] = updated;
  saveJobs(jobs);
  return { ok: true, job: updated };
}

export function setJobPostingStatus(
  id: string,
  status: 'draft' | 'published'
): { ok: boolean; error?: string; job?: QmsJobRecord } {
  const jobs = loadJobs();
  const idx = jobs.findIndex((j) => j.id === id);
  if (idx === -1) return { ok: false, error: 'Job posting not found.' };
  const now = new Date().toISOString();
  const current = jobs[idx];
  const updated: QmsJobRecord = {
    ...current,
    status,
    updatedAt: now,
    publishedAt: status === 'published' ? current.publishedAt || now : undefined,
  };
  jobs[idx] = updated;
  saveJobs(jobs);
  return { ok: true, job: updated };
}

export function deleteJobPosting(id: string): { ok: boolean; error?: string; removed?: QmsJobRecord } {
  const jobs = loadJobs();
  const idx = jobs.findIndex((j) => j.id === id);
  if (idx === -1) return { ok: false, error: 'Job posting not found.' };
  const [removed] = jobs.splice(idx, 1);
  saveJobs(jobs);
  return { ok: true, removed };
}
