const KEY = "webmail:auth-token";

function safeGet(): string | null {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}

function safeSet(value: string): void {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // ignore — token will be lost on reload in restricted contexts
  }
}

function safeRemove(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

// In-memory fallback so the token still works for the current session
// even when localStorage is blocked (e.g. cross-origin iframe preview).
let _memToken: string | null = null;

export function getToken(): string | null {
  return safeGet() ?? _memToken;
}

export function setToken(token: string): void {
  const trimmed = token.trim();
  _memToken = trimmed;
  safeSet(trimmed);
}

export function clearToken(): void {
  _memToken = null;
  safeRemove();
}

export function hasToken(): boolean {
  const t = getToken();
  return !!t && t.length > 0;
}
