/**
 * Thiết lập môi trường giả lập tối thiểu cho Node.js test runner (localStorage, window, Axios adapter).
 */
export const setupBrowserMocks = () => {
  const store = new Map();
  const localStorageMock = {
    getItem: (key) => (store.has(String(key)) ? store.get(String(key)) : null),
    setItem: (key, val) => store.set(String(key), String(val)),
    removeItem: (key) => store.delete(String(key)),
    clear: () => store.clear(),
  };

  globalThis.window = globalThis;
  globalThis.localStorage = localStorageMock;
  if (typeof globalThis.Event === 'undefined') {
    globalThis.Event = class Event {
      constructor(type) {
        this.type = type;
      }
    };
  }
  if (typeof globalThis.dispatchEvent !== 'function') {
    globalThis.dispatchEvent = () => true;
  }
  if (typeof globalThis.addEventListener !== 'function') {
    globalThis.addEventListener = () => {};
  }
  // Tránh BroadcastChannel của Node.js giữ event loop khiến `node --test` không thoát
  globalThis.BroadcastChannel = class MockBroadcastChannel {
    postMessage() {}
    close() {}
  };

  return localStorageMock;
};

/**
 * Tạo Axios error đúng chuẩn HTTP response từ Backend { error: { code, message, details, trace_id } }
 */
export const makeAxiosHttpError = (config, status, data) => {
  const error = new Error(`Request failed with status code ${status}`);
  error.isAxiosError = true;
  error.config = config;
  error.response = {
    status,
    statusText: String(status),
    headers: {},
    config,
    data,
  };
  return error;
};
