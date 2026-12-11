import { CONFIG } from './config.mjs';

export class SkipTestError extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'SkipTestError';
  }
}

export function skip(reason) {
  throw new SkipTestError(reason);
}

export function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

export function assertOk(res, context = 'API request') {
  if (CONFIG.dryRun) return;
  if (!res || !res.ok) {
    const code = res?.error?.code || `HTTP_${res?.status ?? 0}`;
    const msg = res?.error?.message || 'Request failed';
    throw new Error(`${context} failed (${code}): ${msg}`);
  }
}

/**
 * Run a service test suite and collect pass/skip/fail metrics.
 */
export class ServiceRunner {
  constructor(serviceName) {
    this.serviceName = serviceName;
    this.results = [];
  }

  async test(name, fn) {
    const startedAt = Date.now();
    try {
      await fn();
      const durationMs = Date.now() - startedAt;
      this.results.push({ name, status: 'PASS', durationMs });
      console.log(`  [PASS] ${name} (${durationMs}ms)`);
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      if (err instanceof SkipTestError) {
        this.results.push({ name, status: 'SKIP', reason: err.message, durationMs });
        console.log(`  [SKIP] ${name} — ${err.message}`);
      } else {
        this.results.push({ name, status: 'FAIL', reason: err.message, durationMs });
        console.error(`  [FAIL] ${name} — ${err.message}`);
      }
    }
  }

  summary() {
    const passed = this.results.filter((r) => r.status === 'PASS').length;
    const skipped = this.results.filter((r) => r.status === 'SKIP').length;
    const failed = this.results.filter((r) => r.status === 'FAIL').length;
    console.log(
      `\n[${this.serviceName}] Summary: ${passed} passed, ${skipped} skipped, ${failed} failed\n`
    );
    return { serviceName: this.serviceName, passed, skipped, failed, results: this.results };
  }
}
