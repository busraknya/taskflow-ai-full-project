import axios from 'axios';
import { useAuthStore } from '@/store/useAuthStore';

export const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true, // Required for the HttpOnly refresh-token cookie.
});

// Attach the in-memory access token to every request.
api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// On a 401 (Unauthorized), refresh the access token silently and retry.
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: any) => void;
}> = [];

const REFRESH_URL = `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1'}/auth/refresh`;

// Refresh tokens are single-use. If another tab has just rotated the same token,
// the backend answers REFRESH_TOKEN_ROTATED; the browser receives the new cookie
// shortly, so the refresh is retried once.
const requestRefresh = async (): Promise<string> => {
  try {
    const response = await axios.post(REFRESH_URL, {}, { withCredentials: true });
    return response.data.accessToken;
  } catch (err) {
    const code = axios.isAxiosError(err) ? err.response?.data?.code : undefined;
    if (code !== 'REFRESH_TOKEN_ROTATED') throw err;
    await new Promise((resolve) => setTimeout(resolve, 500));
    const response = await axios.post(REFRESH_URL, {}, { withCredentials: true });
    return response.data.accessToken;
  }
};

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token!);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // A 401 on a request that has not been retried yet.
    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        // Another request is already refreshing: wait in the queue.
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        // Request a new access token; the HttpOnly cookie is sent automatically.
        const newAccessToken = await requestRefresh();

        // Keep the new token in memory.
        useAuthStore.getState().setAccessToken(newAccessToken);

        processQueue(null, newAccessToken);

        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return api(originalRequest);
      } catch (refreshError: any) {
        processQueue(refreshError, null);

        // Only a definitive authentication rejection means the refresh
        // cookie is no longer valid. Network errors and 5xx responses are
        // temporary; preserve the in-memory session and let later requests retry.
        const status = refreshError.response?.status;
        if (status === 401 || status === 403) {
          useAuthStore.getState().clearAuth();
          if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
            // Come back to the same page (for example a task link from an email) after signing in.
            const here = window.location.pathname + window.location.search;
            window.location.href = `/login?next=${encodeURIComponent(here)}`;
          }
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);