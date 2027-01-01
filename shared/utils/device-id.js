const DEVICE_ID_KEY = 'taca_device_id';
let memoryDeviceId = null;

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreateDeviceId() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      let existing = window.localStorage.getItem(DEVICE_ID_KEY);
      if (!existing) {
        existing = 'dev-' + generateUuid();
        window.localStorage.setItem(DEVICE_ID_KEY, existing);
      }
      return existing;
    }
  } catch {
    // Fallback to in-memory device id when localStorage is unavailable
  }
  if (!memoryDeviceId) {
    memoryDeviceId = 'dev-' + generateUuid();
  }
  return memoryDeviceId;
}
