const DEVICE_SESSION_STORAGE_KEY = 'shortlinku_device_session_id';

let memorySessionId = '';

function generateSessionId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `dev_${crypto.randomUUID().replace(/-/g, '')}`;
    }
  } catch {
    // fallback below
  }
  return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getCurrentDeviceSessionId(): string {
  if (memorySessionId) return memorySessionId;
  try {
    const stored = localStorage.getItem(DEVICE_SESSION_STORAGE_KEY);
    if (stored) {
      memorySessionId = stored;
      return stored;
    }
  } catch {
    // ignore storage restriction
  }
  return '';
}

export function getOrCreateDeviceSessionId(): string {
  const existing = getCurrentDeviceSessionId();
  if (existing) return existing;
  const fresh = generateSessionId();
  memorySessionId = fresh;
  try {
    localStorage.setItem(DEVICE_SESSION_STORAGE_KEY, fresh);
  } catch {
    // ignore storage restriction
  }
  return fresh;
}

export function rotateDeviceSessionId(): string {
  const fresh = generateSessionId();
  memorySessionId = fresh;
  try {
    localStorage.setItem(DEVICE_SESSION_STORAGE_KEY, fresh);
  } catch {
    // ignore storage restriction
  }
  return fresh;
}
