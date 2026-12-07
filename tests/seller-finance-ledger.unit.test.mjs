import test from 'node:test';
import assert from 'node:assert/strict';
import './test-env.mjs';
import { toLedgerInstant } from '../apps/seller/src/features/finance/services/seller-finance.api.js';

const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

test('toLedgerInstant converts YYYY-MM-DD to valid ISO-8601 UTC instant for from and exclusive end-of-day for to', () => {
  const fromInstant = toLedgerInstant('2026-11-07', { endExclusive: false });
  const toInstant = toLedgerInstant('2026-12-07', { endExclusive: true });

  assert.match(fromInstant, ISO_INSTANT_RE);
  assert.match(toInstant, ISO_INSTANT_RE);

  const expectedFrom = new Date(2026, 10, 7, 0, 0, 0, 0).toISOString();
  const expectedTo = new Date(2026, 11, 8, 0, 0, 0, 0).toISOString();
  assert.equal(fromInstant, expectedFrom);
  assert.equal(toInstant, expectedTo);
  assert.ok(Date.parse(fromInstant) < Date.parse(toInstant));
});

test('toLedgerInstant preserves existing ISO-8601 instant and omits empty values', () => {
  assert.equal(toLedgerInstant('2026-11-07T00:00:00Z'), '2026-11-07T00:00:00Z');
  assert.equal(toLedgerInstant(''), undefined);
  assert.equal(toLedgerInstant(null), undefined);
  assert.equal(toLedgerInstant(undefined), undefined);
});
