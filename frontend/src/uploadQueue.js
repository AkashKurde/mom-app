/**
 * Upload queue with IndexedDB persistence and exponential backoff.
 * - Pending chunks are stored in IndexedDB so they survive refresh.
 * - On load, we resume uploading any pending items.
 * - Idempotency key: sessionId + chunkIndex (backend deduplicates).
 */

const DB_NAME = 'audio-chunk-recorder-queue';
const STORE = 'pending_chunks';
const MAX_RETRIES = 10;
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 60000;

function getDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, ['id']);
        store.createIndex('session', 'sessionId', { unique: false });
      }
    };
  });
}

function idempotencyKey(sessionId, chunkIndex) {
  return `${sessionId}:${chunkIndex}`;
}

/**
 * Serialize a chunk for IndexedDB: we store metadata + blob.
 * Blob is stored as ArrayBuffer in IDB (no File in IDB key path).
 */
export async function enqueue(sessionId, chunkIndex, startTs, endTs, durationSec, mimeType, blob) {
  const id = idempotencyKey(sessionId, chunkIndex);
  const buffer = await blob.arrayBuffer();
  const entry = {
    id,
    sessionId,
    chunkIndex,
    startTs,
    endTs,
    durationSec,
    mimeType,
    buffer,
    retryCount: 0,
    addedAt: new Date().toISOString(),
  };
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Get all pending chunk keys (for UI "queued" state) and full entries for processing.
 */
export async function getAllPending() {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Remove one item after successful upload.
 */
export async function remove(sessionId, chunkIndex) {
  const id = idempotencyKey(sessionId, chunkIndex);
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Update retry count and optionally backoff until time.
 */
export async function updateRetry(sessionId, chunkIndex, retryCount) {
  const id = idempotencyKey(sessionId, chunkIndex);
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const get = store.get(id);
    get.onsuccess = () => {
      const entry = get.result;
      if (!entry) return resolve();
      entry.retryCount = retryCount;
      entry.lastAttemptAt = new Date().toISOString();
      store.put(entry);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Exponential backoff delay in ms.
 */
export function backoffMs(retryCount) {
  const ms = INITIAL_BACKOFF_MS * Math.pow(2, retryCount);
  return Math.min(ms, MAX_BACKOFF_MS);
}

export { MAX_RETRIES, idempotencyKey };
