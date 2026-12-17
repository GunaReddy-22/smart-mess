/**
 * Offline-first IndexedDB storage for the Vendor Scanner PWA (Spec Section 2.4 & 8.2).
 * Caches the mess-scoped student roster snapshot and queues offline scans until connectivity returns.
 */

const DB_NAME = 'messpass_vendor_offline_v1';
const DB_VERSION = 1;
const STORE_ROSTER = 'roster';
const STORE_QUEUE = 'offline_queue';
const STORE_META = 'meta';

export interface CachedRosterStudent {
  qrToken: string;
  rollNumber: string;
  name: string;
  allottedMess: 'MESS_A' | 'MESS_B';
  status: 'ACTIVE' | 'REBATE' | 'SUSPENDED';
}

export interface QueuedOfflineScan {
  id: string;
  qrToken?: string;
  rollNumber: string;
  studentName: string;
  manualOverride: boolean;
  scannedAt: string;
  mealKey: string; // e.g., 2026-12-15::DINNER
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ROSTER)) {
        const rosterStore = db.createObjectStore(STORE_ROSTER, { keyPath: 'qrToken' });
        rosterStore.createIndex('rollNumber', 'rollNumber', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveRosterSnapshot(
  students: CachedRosterStudent[],
  savedAt: string
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_ROSTER, STORE_META], 'readwrite');
    const rosterStore = tx.objectStore(STORE_ROSTER);
    rosterStore.clear();
    for (const s of students) {
      rosterStore.put(s);
    }
    tx.objectStore(STORE_META).put({ key: 'snapshotSavedAt', value: savedAt });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getSnapshotSavedAt(): Promise<string | null> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get('snapshotSavedAt');
    req.onsuccess = () => resolve((req.result?.value as string) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function lookupOfflineStudent(params: {
  qrToken?: string;
  rollNumber?: string;
}): Promise<CachedRosterStudent | null> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_ROSTER, 'readonly');
    const store = tx.objectStore(STORE_ROSTER);
    const req = params.qrToken
      ? store.get(params.qrToken)
      : store.index('rollNumber').get((params.rollNumber ?? '').toUpperCase());
    req.onsuccess = () => resolve((req.result as CachedRosterStudent) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function enqueueOfflineScan(entry: QueuedOfflineScan): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getQueuedOfflineScans(): Promise<QueuedOfflineScan[]> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_QUEUE, 'readonly');
    const req = tx.objectStore(STORE_QUEUE).getAll();
    req.onsuccess = () => resolve((req.result as QueuedOfflineScan[]) ?? []);
    req.onerror = () => resolve([]);
  });
}

export async function clearQueuedOfflineScans(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
