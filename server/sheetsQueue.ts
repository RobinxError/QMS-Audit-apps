import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { StoredUserRecord } from './security.ts';

export const SHEETS_HEADER_ROW = [
  'Registration ID',
  'Full Name',
  'Username',
  'Email Address',
  'Factory Name',
  'Department',
  'Designation',
  'Assigned Role',
  'Registration Date',
  'Approval Date',
  'Account Status',
  'Approved By',
] as const;

export interface SheetSyncRowPayload {
  registrationId: string;
  fullName: string;
  username: string;
  emailAddress: string;
  factoryName: string;
  department: string;
  designation: string;
  assignedRole: string;
  registrationDate: string;
  approvalDate: string;
  accountStatus: string;
  approvedBy: string;
}

export interface SheetSyncQueueItem {
  id: string;
  userId: string;
  registrationId: string;
  action: 'approved' | 'role_changed' | 'status_changed' | 'manual_sync';
  payload: SheetSyncRowPayload;
  syncStatus: 'pending' | 'synced' | 'failed';
  attempts: number;
  lastAttemptAt?: string;
  syncedAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SheetSyncConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetTabName: string;
  connectedByEmail?: string;
  connectedByName?: string;
  lastSyncedAt?: string;
  autoSyncEnabled: boolean;
}

const DATA_DIR = path.resolve('data');
const QUEUE_FILE = path.join(DATA_DIR, 'sheetsSyncQueue.json');
const CONFIG_FILE = path.join(DATA_DIR, 'sheetsConfig.json');

const DEFAULT_CONFIG: SheetSyncConfig = {
  spreadsheetId: '',
  spreadsheetTitle: '',
  spreadsheetUrl: '',
  sheetTabName: 'Approved Users',
  autoSyncEnabled: true,
};

function readJsonSafe<T>(file: string, fallback: T): T {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
    }
  } catch (err) {
    console.error(`Failed reading ${path.basename(file)}:`, err);
  }
  return fallback;
}

function writeJsonSafe(file: string, data: unknown): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error(`Failed writing ${path.basename(file)}:`, err);
  }
}

let syncQueue: SheetSyncQueueItem[] = readJsonSafe<SheetSyncQueueItem[]>(QUEUE_FILE, []);
let syncConfig: SheetSyncConfig = {
  ...DEFAULT_CONFIG,
  ...readJsonSafe<Partial<SheetSyncConfig>>(CONFIG_FILE, {}),
};

/**
 * Strictly constructs the 12 approved non-sensitive columns.
 * Never includes passwords, hashes, salts, OTPs, tokens, or SMTP secrets.
 */
export function buildSheetRowPayload(
  user: StoredUserRecord,
  factoryNameOverride?: string
): SheetSyncRowPayload {
  const regDate = user.createdAt ? user.createdAt.slice(0, 10) : '';
  const appDate = user.approvedAt ? user.approvedAt.slice(0, 10) : '';
  return {
    registrationId: user.registrationId || user.id,
    fullName: String(user.fullName || '').trim(),
    username: String(user.username || '').trim(),
    emailAddress: String(user.email || '').trim(),
    factoryName: String(factoryNameOverride || user.requestedFactoryName || '').trim(),
    department: String(user.department || '').trim(),
    designation: String(user.designation || '').trim(),
    assignedRole: String(user.role || '').trim(),
    registrationDate: regDate,
    approvalDate: appDate,
    accountStatus: String(user.status || '').trim(),
    approvedBy: String(user.approvedBy || '').trim(),
  };
}

/**
 * Enqueues or updates an existing record in the queue (deduplicated strictly by registrationId).
 */
export function enqueueUserForSheetsSync(params: {
  user: StoredUserRecord;
  action: SheetSyncQueueItem['action'];
  factoryName?: string;
}): SheetSyncQueueItem {
  const payload = buildSheetRowPayload(params.user, params.factoryName);
  const now = new Date().toISOString();

  const existingIdx = syncQueue.findIndex(
    (item) => item.registrationId === payload.registrationId || item.userId === params.user.id
  );

  if (existingIdx >= 0) {
    const existing = syncQueue[existingIdx];
    const updated: SheetSyncQueueItem = {
      ...existing,
      userId: params.user.id,
      registrationId: payload.registrationId,
      action: params.action,
      payload,
      syncStatus: 'pending',
      lastError: undefined,
      updatedAt: now,
    };
    syncQueue[existingIdx] = updated;
    writeJsonSafe(QUEUE_FILE, syncQueue);
    return updated;
  }

  const created: SheetSyncQueueItem = {
    id: 'sq_' + crypto.randomBytes(6).toString('hex'),
    userId: params.user.id,
    registrationId: payload.registrationId,
    action: params.action,
    payload,
    syncStatus: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
  syncQueue.unshift(created);
  writeJsonSafe(QUEUE_FILE, syncQueue);
  return created;
}

export function getSheetsSyncQueue(): SheetSyncQueueItem[] {
  return [...syncQueue].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getSheetsQueueStats() {
  const pendingSyncCount = syncQueue.filter((i) => i.syncStatus === 'pending').length;
  const failedSyncCount = syncQueue.filter((i) => i.syncStatus === 'failed').length;
  const syncedCount = syncQueue.filter((i) => i.syncStatus === 'synced').length;
  return { pendingSyncCount, failedSyncCount, syncedCount, total: syncQueue.length };
}

export function acknowledgeSheetsSyncItems(
  results: { registrationId: string; status: 'synced' | 'failed'; error?: string }[]
): SheetSyncQueueItem[] {
  const now = new Date().toISOString();
  let anySynced = false;

  for (const res of results) {
    if (!res || !res.registrationId) continue;
    const item = syncQueue.find((i) => i.registrationId === res.registrationId);
    if (!item) continue;
    item.attempts = (item.attempts || 0) + 1;
    item.lastAttemptAt = now;
    item.updatedAt = now;
    if (res.status === 'synced') {
      item.syncStatus = 'synced';
      item.syncedAt = now;
      item.lastError = undefined;
      anySynced = true;
    } else {
      item.syncStatus = 'failed';
      item.lastError = String(res.error || 'Sync failed').slice(0, 300);
    }
  }

  writeJsonSafe(QUEUE_FILE, syncQueue);
  if (anySynced) {
    syncConfig.lastSyncedAt = now;
    writeJsonSafe(CONFIG_FILE, syncConfig);
  }
  return getSheetsSyncQueue();
}

export function getSheetsConfig(): SheetSyncConfig {
  return { ...syncConfig };
}

export function updateSheetsConfig(partial: Partial<SheetSyncConfig>): SheetSyncConfig {
  syncConfig = {
    spreadsheetId:
      typeof partial.spreadsheetId === 'string'
        ? partial.spreadsheetId.trim().slice(0, 180)
        : syncConfig.spreadsheetId,
    spreadsheetTitle:
      typeof partial.spreadsheetTitle === 'string'
        ? partial.spreadsheetTitle.trim().slice(0, 200)
        : syncConfig.spreadsheetTitle,
    spreadsheetUrl:
      typeof partial.spreadsheetUrl === 'string' &&
      (partial.spreadsheetUrl === '' || /^https:\/\/docs\.google\.com\/spreadsheets\//i.test(partial.spreadsheetUrl))
        ? partial.spreadsheetUrl.trim().slice(0, 400)
        : syncConfig.spreadsheetUrl,
    sheetTabName:
      typeof partial.sheetTabName === 'string' && partial.sheetTabName.trim()
        ? partial.sheetTabName.trim().slice(0, 100)
        : syncConfig.sheetTabName || 'Approved Users',
    connectedByEmail:
      typeof partial.connectedByEmail === 'string'
        ? partial.connectedByEmail.trim().slice(0, 160)
        : syncConfig.connectedByEmail,
    connectedByName:
      typeof partial.connectedByName === 'string'
        ? partial.connectedByName.trim().slice(0, 120)
        : syncConfig.connectedByName,
    lastSyncedAt: partial.lastSyncedAt ?? syncConfig.lastSyncedAt,
    autoSyncEnabled:
      typeof partial.autoSyncEnabled === 'boolean'
        ? partial.autoSyncEnabled
        : syncConfig.autoSyncEnabled,
  };
  writeJsonSafe(CONFIG_FILE, syncConfig);
  return getSheetsConfig();
}
