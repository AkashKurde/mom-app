import { apiClient, API_BASE } from './axios.js';

/**
 * Upload a single chunk. Idempotent by (sessionId, chunkIndex) on backend.
 * @param {string} sessionId
 * @param {{ chunkIndex: number, startTs: string, endTs: string, durationSec: number, mimeType?: string, file: File }} payload
 * @returns {Promise<{ chunk_index: number, file_path: string, uploaded_at: string }>}
 */
export async function uploadChunk(sessionId, payload) {
  const {
    chunkIndex,
    startTs,
    endTs,
    durationSec,
    mimeType = 'audio/webm;codecs=opus',
    file,
  } = payload;
  const form = new FormData();
  form.append('chunk_index', String(chunkIndex));
  form.append('start_ts', startTs);
  form.append('end_ts', endTs);
  form.append('duration_sec', String(durationSec));
  form.append('mime_type', mimeType);
  form.append('file', file);
  const { data } = await apiClient.post(
    `/sessions/${sessionId}/chunks`,
    form
  );
  return data;
}

/**
 * List all chunks for a session, ordered by chunk_index.
 * @param {string} sessionId
 * @returns {Promise<Array<{ chunk_index: number, start_ts: string, end_ts: string, duration_sec: number, uploaded_at: string, file_path: string }>>}
 */
export async function listChunks(sessionId) {
  const { data } = await apiClient.get(`/sessions/${sessionId}/chunks`);
  return data.chunks ?? [];
}

/**
 * URL to download a chunk file (for <a href> or window.open).
 * @param {string} sessionId
 * @param {number} chunkIndex
 * @returns {string}
 */
export function chunkDownloadUrl(sessionId, chunkIndex) {
  const base = API_BASE.replace(/\/$/, '');
  return `${base}/sessions/${sessionId}/chunks/${chunkIndex}/download`;
}
