import { ApiClient } from './lib/client.mjs';
import { CONFIG, loadState, saveState } from './lib/config.mjs';

import { run as runAuthUser } from './services/01-auth-user.mjs';
import { run as runAdminKyc } from './services/02-admin-kyc.mjs';
import { run as runProductCatalog } from './services/03-product-catalog.mjs';
import { run as runInventory } from './services/04-inventory.mjs';
import { run as runSearch } from './services/05-search.mjs';
import { run as runVoucher } from './services/06-voucher.mjs';
import { run as runCartOrder } from './services/07-cart-order.mjs';
import { run as runPaymentFinance } from './services/08-payment-finance.mjs';
import { run as runShipment } from './services/09-shipment.mjs';
import { run as runRatingComment } from './services/10-rating-comment.mjs';
import { run as runMessageChat } from './services/11-message-chat.mjs';
import { run as runNotification } from './services/12-notification.mjs';

const SERVICE_MODULES = [
  { id: '01', name: '01-auth-user', fn: runAuthUser },
  { id: '02', name: '02-admin-kyc', fn: runAdminKyc },
  { id: '03', name: '03-product-catalog', fn: runProductCatalog },
  { id: '04', name: '04-inventory', fn: runInventory },
  { id: '05', name: '05-search', fn: runSearch },
  { id: '06', name: '06-voucher', fn: runVoucher },
  { id: '07', name: '07-cart-order', fn: runCartOrder },
  { id: '08', name: '08-payment-finance', fn: runPaymentFinance },
  { id: '09', name: '09-shipment', fn: runShipment },
  { id: '10', name: '10-rating-comment', fn: runRatingComment },
  { id: '11', name: '11-message-chat', fn: runMessageChat },
  { id: '12', name: '12-notification', fn: runNotification },
];

function parseOnlyFilter() {
  const arg = process.argv.find((a) => a.startsWith('--only='));
  if (!arg) return null;
  return new Set(
    arg
      .slice('--only='.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

async function main() {
  const onlySet = parseOnlyFilter();
  const targets = onlySet
    ? SERVICE_MODULES.filter((m) => onlySet.has(m.id) || onlySet.has(m.name))
    : SERVICE_MODULES;

  console.log('============================================================');
  console.log(' TACA ECOMMERCE — API FUNCTIONAL TEST & SEED SUITE');
  console.log(` Gateway : ${CONFIG.apiBaseUrl}`);
  console.log(` Mode    : ${CONFIG.dryRun ? 'DRY-RUN (no network)' : 'LIVE GATEWAY'}`);
  console.log(` Services: ${targets.map((t) => t.name).join(', ')}`);
  console.log('============================================================\n');

  const client = new ApiClient();
  const state = loadState();
  const ctx = { client, state, shared: true };

  const summaries = [];
  for (const mod of targets) {
    console.log(`>>> Running ${mod.name}...`);
    const summary = await mod.fn(ctx);
    summaries.push(summary);
  }

  saveState(state);

  const totals = summaries.reduce(
    (acc, s) => {
      acc.passed += s.passed;
      acc.skipped += s.skipped;
      acc.failed += s.failed;
      return acc;
    },
    { passed: 0, skipped: 0, failed: 0 }
  );

  console.log('============================================================');
  console.log(' FINAL REPORT');
  console.log('============================================================');
  for (const s of summaries) {
    console.log(
      ` - ${s.serviceName.padEnd(22)} | PASS: ${String(s.passed).padStart(2)} | SKIP: ${String(s.skipped).padStart(2)} | FAIL: ${String(s.failed).padStart(2)}`
    );
  }
  console.log('------------------------------------------------------------');
  console.log(
    ` TOTAL: ${totals.passed} passed, ${totals.skipped} skipped, ${totals.failed} failed`
  );
  console.log('============================================================');

  process.exit(totals.failed > 0 ? 1 : 0);
}

main();
