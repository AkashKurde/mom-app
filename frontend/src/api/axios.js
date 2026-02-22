/**
 * Axios instance for the Audio Chunk Recorder API.
 * Base URL from VITE_API_BASE (default /api for Vite proxy in dev).
 */

import axios from 'axios';

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api';

export const apiClient = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Response: pass through data; FormData requests must not set Content-Type (browser sets multipart boundary).
apiClient.interceptors.request.use((config) => {
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }
  return config;
});

// On error, throw with backend message (detail string or array)
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const message =
      error.response?.data?.detail != null
        ? Array.isArray(error.response.data.detail)
          ? error.response.data.detail.map((e) => e.msg || e).join(', ')
          : error.response.data.detail
        : error.message || 'Request failed';
    throw new Error(message);
  }
);

export { API_BASE };
