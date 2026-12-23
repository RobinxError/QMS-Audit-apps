import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { SheetSyncQueueItem, SheetSyncRowPayload } from '../types/audit';

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
export const SHEETS_DEFAULT_TITLE = 'Total QMS Audit Management — Approved Users';
export const SHEETS_DEFAULT_TAB = 'Approved Users';

export const SHEETS_HEADERS = [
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

// Strictly in-memory token storage (NEVER persisted to localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let inMemoryUser: { email: string; displayName: string } | null = null;
let tokenListenersInitialized = false;

function getFirebaseAuth() {
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  const auth = getAuth(app);
  if (!tokenListenersInitialized) {
    tokenListenersInitialized = true;
    onAuthStateChanged(auth, (fbUser: User | null) => {
      if (!fbUser) {
        inMemoryAccessToken = null;
        inMemoryUser = null;
      } else if (inMemoryUser && inMemoryUser.email !== fbUser.email) {
        inMemoryAccessToken = null;
        inMemoryUser = {
          email: fbUser.email || '',
          displayName: fbUser.displayName || fbUser.email || 'Authorized User',
        };
      }
    });
  }
  return auth;
}

export function getGoogleSheetsConnectionState() {
  return {
    connected: Boolean(inMemoryAccessToken),
    email: inMemoryUser?.email || '',
    displayName: inMemoryUser?.displayName || '',
  };
}

export async function connectGoogleSheetsAccount(): Promise<{
  success: boolean;
  email?: string;
  displayName?: string;
  error?: string;
}> {
  try {
    const auth = getFirebaseAuth();
    const provider = new GoogleAuthProvider();
    provider.addScope(SHEETS_SCOPE);
    provider.setCustomParameters({ prompt: 'select_account' });

    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      return {
        success: false,
        error: 'Google sign-in completed, but spreadsheet access was not granted.',
      };
    }

    inMemoryAccessToken = credential.accessToken;
    inMemoryUser = {
      email: result.user.email || '',
      displayName: result.user.displayName || result.user.email || 'Authorized Super Admin',
    };

    return {
      success: true,
      email: inMemoryUser.email,
      displayName: inMemoryUser.displayName,
    };
  } catch (err: any) {
    const msg =
      err?.code === 'auth/popup-closed-by-user'
        ? 'Google sign-in window was closed before completing authorization.'
        : err?.message || 'Failed to connect Google account for Google Sheets.';
    return { success: false, error: msg };
  }
}

export async function disconnectGoogleSheetsAccount(): Promise<void> {
  inMemoryAccessToken = null;
  inMemoryUser = null;
  try {
    const auth = getFirebaseAuth();
    await signOut(auth);
  } catch {
    // Ignore sign-out errors
  }
}

function getAuthHeader(): Record<string, string> {
  if (!inMemoryAccessToken) {
    throw new Error('GOOGLE_SHEETS_NOT_CONNECTED');
  }
  return {
    Authorization: `Bearer ${inMemoryAccessToken}`,
    'Content-Type': 'application/json',
  };
}

function toRowValues(p: SheetSyncRowPayload): string[] {
  return [
    p.registrationId || '',
    p.fullName || '',
    p.username || '',
    p.emailAddress || '',
    p.factoryName || '',
    p.department || '',
    p.designation || '',
    p.assignedRole || '',
    p.registrationDate || '',
    p.approvalDate || '',
    p.accountStatus || '',
    p.approvedBy || '',
  ];
}

function quoteSheetTab(tabName: string): string {
  const escaped = tabName.replace(/'/g, "''");
  return `'${escaped}'`;
}

/**
 * Fetches spreadsheet metadata to identify actual tab name (never hardcoding "Sheet1").
 */
export async function getSpreadsheetMetadata(spreadsheetId: string): Promise<{
  ok: boolean;
  title?: string;
  url?: string;
  firstTabName?: string;
  needsReauth?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,spreadsheetUrl,sheets.properties.title`,
      { headers: getAuthHeader() }
    );
    if (res.status === 401) {
      inMemoryAccessToken = null;
      return { ok: false, needsReauth: true, error: 'Google session expired. Please reconnect Google Sheets.' };
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return { ok: false, error: errData?.error?.message || `Google Sheets returned HTTP ${res.status}.` };
    }
    const data = await res.json();
    const firstTabName = data?.sheets?.[0]?.properties?.title || SHEETS_DEFAULT_TAB;
    return {
      ok: true,
      title: data?.properties?.title || SHEETS_DEFAULT_TITLE,
      url: data?.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
      firstTabName,
    };
  } catch (err: any) {
    if (err?.message === 'GOOGLE_SHEETS_NOT_CONNECTED') {
      return { ok: false, needsReauth: true, error: 'Please connect Google Sheets first.' };
    }
    return { ok: false, error: err?.message || 'Could not reach Google Sheets.' };
  }
}

export async function createApprovedUsersSpreadsheet(title = SHEETS_DEFAULT_TITLE): Promise<{
  success: boolean;
  spreadsheetId?: string;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  sheetTabName?: string;
  needsReauth?: boolean;
  error?: string;
}> {
  try {
    const headers = getAuthHeader();
    const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        properties: { title },
        sheets: [
          {
            properties: {
              title: SHEETS_DEFAULT_TAB,
              gridProperties: {
                frozenRowCount: 1,
                rowCount: 1000,
                columnCount: SHEETS_HEADERS.length,
              },
            },
          },
        ],
      }),
    });

    if (res.status === 401) {
      inMemoryAccessToken = null;
      return { success: false, needsReauth: true, error: 'Google session expired. Please reconnect Google Sheets.' };
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return { success: false, error: errData?.error?.message || 'Failed to create Google Sheet.' };
    }

    const created = await res.json();
    const spreadsheetId = created.spreadsheetId as string;
    const spreadsheetUrl =
      (created.spreadsheetUrl as string) || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
    const sheetTabName = created?.sheets?.[0]?.properties?.title || SHEETS_DEFAULT_TAB;
    const sheetId = created?.sheets?.[0]?.properties?.sheetId ?? 0;

    // Write the 12 exact column headers
    const headerRange = `${quoteSheetTab(sheetTabName)}!A1:L1`;
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(headerRange)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({ values: [[...SHEETS_HEADERS]] }),
      }
    );

    // Format header row neatly (dark slate background, bold white text)
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                  startColumnIndex: 0,
                  endColumnIndex: SHEETS_HEADERS.length,
                },
                cell: {
                  userEnteredFormat: {
                    backgroundColor: { red: 0.06, green: 0.09, blue: 0.16 },
                    textFormat: {
                      bold: true,
                      foregroundColor: { red: 1, green: 1, blue: 1 },
                    },
                  },
                },
                fields: 'userEnteredFormat(backgroundColor,textFormat)',
              },
            },
          ],
        }),
      }
    ).catch(() => {});

    return {
      success: true,
      spreadsheetId,
      spreadsheetTitle: created?.properties?.title || title,
      spreadsheetUrl,
      sheetTabName,
    };
  } catch (err: any) {
    if (err?.message === 'GOOGLE_SHEETS_NOT_CONNECTED') {
      return { success: false, needsReauth: true, error: 'Please connect Google Sheets first.' };
    }
    return { success: false, error: err?.message || 'Could not create spreadsheet.' };
  }
}

export async function ensureHeaderRow(spreadsheetId: string, tabName: string): Promise<void> {
  const headers = getAuthHeader();
  const range = `${quoteSheetTab(tabName)}!A1:L1`;
  const readRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    { headers }
  );
  if (!readRes.ok) return;
  const data = await readRes.json();
  const firstRow = data?.values?.[0] || [];
  if (firstRow.length === 0 || firstRow[0] !== SHEETS_HEADERS[0]) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({ values: [[...SHEETS_HEADERS]] }),
      }
    );
  }
}

/**
 * Upserts approved user records into the connected Google Sheet by Registration ID (Column A).
 * Updates existing row on role/status change; appends new row if not found. Never creates duplicates.
 */
export async function syncQueueItemsToGoogleSheet(params: {
  spreadsheetId: string;
  sheetTabName?: string;
  items: SheetSyncQueueItem[];
}): Promise<{
  results: { registrationId: string; status: 'synced' | 'failed'; error?: string }[];
  needsReauth?: boolean;
  error?: string;
}> {
  if (params.items.length === 0) {
    return { results: [] };
  }

  const meta = await getSpreadsheetMetadata(params.spreadsheetId);
  if (!meta.ok) {
    return {
      results: params.items.map((i) => ({
        registrationId: i.registrationId,
        status: 'failed',
        error: meta.error,
      })),
      needsReauth: meta.needsReauth,
      error: meta.error,
    };
  }

  const tabName = params.sheetTabName || meta.firstTabName || SHEETS_DEFAULT_TAB;
  const headers = getAuthHeader();

  try {
    await ensureHeaderRow(params.spreadsheetId, tabName);

    // Fetch existing Registration IDs in Column A for deduplication
    const idRange = `${quoteSheetTab(tabName)}!A:A`;
    const colRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(params.spreadsheetId)}/values/${encodeURIComponent(idRange)}`,
      { headers }
    );
    if (colRes.status === 401) {
      inMemoryAccessToken = null;
      return {
        results: params.items.map((i) => ({
          registrationId: i.registrationId,
          status: 'failed',
          error: 'Google session expired. Please reconnect.',
        })),
        needsReauth: true,
        error: 'Google session expired. Please reconnect Google Sheets.',
      };
    }

    const colData = await colRes.json();
    const existingRows: string[][] = Array.isArray(colData?.values) ? colData.values : [];
    const idToRowNumber = new Map<string, number>();
    existingRows.forEach((row, index) => {
      const regId = (row?.[0] || '').trim();
      if (index > 0 && regId) {
        idToRowNumber.set(regId, index + 1); // 1-indexed sheet row
      }
    });

    const results: { registrationId: string; status: 'synced' | 'failed'; error?: string }[] = [];

    for (const item of params.items) {
      const rowValues = toRowValues(item.payload);
      const existingRowNum = idToRowNumber.get(item.registrationId);

      try {
        if (existingRowNum) {
          const updateRange = `${quoteSheetTab(tabName)}!A${existingRowNum}:L${existingRowNum}`;
          const upRes = await fetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(params.spreadsheetId)}/values/${encodeURIComponent(updateRange)}?valueInputOption=USER_ENTERED`,
            {
              method: 'PUT',
              headers,
              body: JSON.stringify({ values: [rowValues] }),
            }
          );
          if (!upRes.ok) {
            throw new Error(`HTTP ${upRes.status} updating row ${existingRowNum}`);
          }
        } else {
          const appendRange = `${quoteSheetTab(tabName)}!A:L`;
          const apRes = await fetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(params.spreadsheetId)}/values/${encodeURIComponent(appendRange)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({ values: [rowValues] }),
            }
          );
          if (!apRes.ok) {
            throw new Error(`HTTP ${apRes.status} appending row`);
          }
          const apData = await apRes.json();
          const updatedRange = apData?.updates?.updatedRange as string | undefined;
          const rowMatch = updatedRange?.match(/!A(\d+):/i);
          if (rowMatch) {
            idToRowNumber.set(item.registrationId, parseInt(rowMatch[1], 10));
          }
        }
        results.push({ registrationId: item.registrationId, status: 'synced' });
      } catch (err: any) {
        results.push({
          registrationId: item.registrationId,
          status: 'failed',
          error: err?.message || 'Failed to sync row',
        });
      }
    }

    return { results };
  } catch (err: any) {
    return {
      results: params.items.map((i) => ({
        registrationId: i.registrationId,
        status: 'failed',
        error: err?.message || 'Sync error',
      })),
      error: err?.message || 'Sync error',
    };
  }
}
