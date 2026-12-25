import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
} from 'firebase/firestore';
import type { QmsJobPosting } from '../types/audit';
import { getFirebaseAuth, getFirebaseDb } from './firebaseClient';

export function isSafeExternalHref(raw: string): boolean {
  try {
    const u = new URL((raw || '').trim());
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export async function fetchPublishedJobs(): Promise<QmsJobPosting[]> {
  const db = getFirebaseDb();
  try {
    const q = query(collection(db, 'qmsJobs'), where('status', '==', 'published'), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as QmsJobPosting)
      .sort((a, b) => (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || ''));
  } catch {
    return [];
  }
}

export async function fetchAdminJobs(): Promise<{
  success: boolean;
  jobs: QmsJobPosting[];
  error?: string;
}> {
  const db = getFirebaseDb();
  try {
    const snap = await getDocs(query(collection(db, 'qmsJobs'), limit(100)));
    const jobs = snap.docs
      .map((d) => d.data() as QmsJobPosting)
      .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
    return { success: true, jobs };
  } catch (err) {
    return {
      success: false,
      jobs: [],
      error: err instanceof Error ? err.message : 'Could not load job postings.',
    };
  }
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
  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) return { success: false, error: 'You must be signed in as Super Admin.' };

  const db = getFirebaseDb();
  const id = `job-${Date.now()}`;
  const now = new Date().toISOString();
  const job: QmsJobPosting = {
    id,
    title: payload.title.trim().slice(0, 160),
    companyName: payload.companyName.trim().slice(0, 160),
    location: payload.location.trim().slice(0, 160),
    department: payload.department.trim().slice(0, 120),
    experience: payload.experience.trim().slice(0, 120),
    salary: (payload.salary || '').trim().slice(0, 120),
    deadline: payload.deadline.trim().slice(0, 40),
    description: payload.description.trim().slice(0, 5000),
    applyUrl: payload.applyUrl.trim().slice(0, 500),
    status: payload.status,
    createdBy: uid,
    createdByName: auth.currentUser?.displayName || auth.currentUser?.email || 'Super Admin',
    createdAt: now,
    updatedAt: now,
    ...(payload.status === 'published' ? { publishedAt: now } : {}),
  };
  try {
    await setDoc(doc(db, 'qmsJobs', id), job);
    return { success: true, job };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Could not create job posting.' };
  }
}

export async function updateJobApi(id: string, payload: Partial<JobFormInput>): Promise<{
  success: boolean;
  job?: QmsJobPosting;
  error?: string;
}> {
  const db = getFirebaseDb();
  const now = new Date().toISOString();
  try {
    const patch: Record<string, any> = { updatedAt: now };
    if (payload.title !== undefined) patch.title = payload.title.trim().slice(0, 160);
    if (payload.companyName !== undefined) patch.companyName = payload.companyName.trim().slice(0, 160);
    if (payload.location !== undefined) patch.location = payload.location.trim().slice(0, 160);
    if (payload.department !== undefined) patch.department = payload.department.trim().slice(0, 120);
    if (payload.experience !== undefined) patch.experience = payload.experience.trim().slice(0, 120);
    if (payload.salary !== undefined) patch.salary = payload.salary.trim().slice(0, 120);
    if (payload.deadline !== undefined) patch.deadline = payload.deadline.trim().slice(0, 40);
    if (payload.description !== undefined) patch.description = payload.description.trim().slice(0, 5000);
    if (payload.applyUrl !== undefined) patch.applyUrl = payload.applyUrl.trim().slice(0, 500);
    if (payload.status !== undefined) {
      patch.status = payload.status;
      if (payload.status === 'published') patch.publishedAt = now;
    }
    await updateDoc(doc(db, 'qmsJobs', id), patch);
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Could not update job posting.' };
  }
}

export async function setJobStatusApi(
  id: string,
  status: 'draft' | 'published'
): Promise<{
  success: boolean;
  job?: QmsJobPosting;
  error?: string;
}> {
  return updateJobApi(id, { status });
}

export async function deleteJobApi(id: string): Promise<{
  success: boolean;
  error?: string;
}> {
  const db = getFirebaseDb();
  try {
    await deleteDoc(doc(db, 'qmsJobs', id));
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Could not delete job posting.' };
  }
}
