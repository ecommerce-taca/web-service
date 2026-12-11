import crypto from 'node:crypto';
import { CONFIG } from './config.mjs';

/**
 * Lightweight API Gateway HTTP client matching shared/utils/api-client.js headers.
 */
export class ApiClient {
  constructor(baseUrl = CONFIG.apiBaseUrl) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.tokens = {
      buyer: null,
      seller: null,
      admin: null,
    };
  }

  setToken(role, token) {
    if (token) {
      this.tokens[role] = token;
    }
  }

  getToken(role) {
    return this.tokens[role] || null;
  }

  buildUrl(endpoint, params) {
    const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const url = new URL(`${this.baseUrl}${cleanPath}`);
    if (params && typeof params === 'object') {
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue;
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  async request(method, endpoint, options = {}) {
    const {
      role = null,
      body = undefined,
      params = undefined,
      headers = {},
      idempotent = false,
    } = options;

    const url = this.buildUrl(endpoint, params);
    const reqHeaders = {
      Accept: 'application/json',
      'X-Request-ID': crypto.randomUUID(),
      ...headers,
    };

    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json; charset=utf-8';
    }
    if (idempotent && !reqHeaders['Idempotency-Key']) {
      reqHeaders['Idempotency-Key'] = crypto.randomUUID();
    }
    if (role && this.tokens[role]) {
      reqHeaders.Authorization = `Bearer ${this.tokens[role]}`;
    }

    if (CONFIG.dryRun) {
      if (CONFIG.verbose) {
        console.log(`  [DRY-RUN] ${method} ${url}`);
      }
      return {
        ok: true,
        status: 200,
        dryRun: true,
        data: { dryRun: true, method, url, body },
        raw: { data: { dryRun: true } },
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONFIG.timeoutMs);

    try {
      const res = await fetch(url, {
        method,
        headers: reqHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = { rawText: text };
      }

      if (CONFIG.verbose) {
        console.log(`  [${res.status}] ${method} ${url}`);
      }

      return {
        ok: res.ok,
        status: res.status,
        data: json?.data !== undefined ? json.data : json,
        meta: json?.meta || null,
        error: json?.error || null,
        raw: json,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: {
          code: err.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR',
          message: err.message,
        },
        raw: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  get(endpoint, options) {
    return this.request('GET', endpoint, options);
  }
  post(endpoint, body, options = {}) {
    return this.request('POST', endpoint, { ...options, body });
  }
  put(endpoint, body, options = {}) {
    return this.request('PUT', endpoint, { ...options, body });
  }
  patch(endpoint, body, options = {}) {
    return this.request('PATCH', endpoint, { ...options, body });
  }
  delete(endpoint, options) {
    return this.request('DELETE', endpoint, options);
  }
}
