import { apiClient } from './axios.js';

/**
 * Create a new recording session.
 * @param {number | null} chunkIntervalSec - Optional; 30–3600. Default from backend if null.
 * @returns {Promise<{ session_id: string, created_at: string }>}
 */
export async function createSession(chunkIntervalSec = null) {
  const body =
    chunkIntervalSec != null ? { chunk_interval_sec: chunkIntervalSec } : {};
  const { data } = await apiClient.post('/sessions', body);
  return data;
}

/**
 * Mark session as stopped (set end_time).
 * @param {string} sessionId
 * @returns {Promise<{ session_id: string, end_time: string }>}
 */
export async function stopSession(sessionId) {
  const { data } = await apiClient.patch(`/sessions/${sessionId}/stop`);
  return data;
}
