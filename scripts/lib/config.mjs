import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');
export const STATE_FILE = path.resolve(__dirname, '../.state.json');

/**
 * Load simple key=value pairs from root .env without overwriting existing process.env.
 */
function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

const gatewayTarget = (
  process.env.TEST_GATEWAY_URL ||
  process.env.VITE_GATEWAY_TARGET ||
  'http://localhost:8081'
).replace(/\/+$/, '');

const apiPrefix = (process.env.VITE_API_URL || '/api/v1').replace(/\/+$/, '');

export const CONFIG = {
  gatewayTarget,
  apiBaseUrl: `${gatewayTarget}${apiPrefix.startsWith('/') ? apiPrefix : `/${apiPrefix}`}`,
  timeoutMs: Number(process.env.TEST_API_TIMEOUT_MS || 15000),
  dryRun: process.argv.includes('--dry-run'),
  seedOnly: process.argv.includes('--seed-only'),
  verbose: process.argv.includes('--verbose') || process.env.TEST_VERBOSE === 'true',

  accounts: {
    buyer: {
      identifier: process.env.TEST_BUYER_EMAIL || 'buyer.test@taca.vn',
      password: process.env.TEST_BUYER_PASSWORD || 'Taca@123456',
      full_name: process.env.TEST_BUYER_NAME || 'Nguyễn Văn Mua',
      phone: process.env.TEST_BUYER_PHONE || '0901000111',
    },
    seller: {
      identifier: process.env.TEST_SELLER_EMAIL || 'seller.test@taca.vn',
      password: process.env.TEST_SELLER_PASSWORD || 'Taca@123456',
      full_name: process.env.TEST_SELLER_NAME || 'Trần Thị Bán',
      phone: process.env.TEST_SELLER_PHONE || '0902000222',
    },
    admin: {
      identifier: process.env.TEST_ADMIN_EMAIL || 'admin@taca.vn',
      password: process.env.TEST_ADMIN_PASSWORD || 'Admin@123456',
    },
  },
};

export function loadState() {
  if (!fs.existsSync(STATE_FILE)) {
    return {
      tokens: {},
      users: {},
      categories: [],
      products: [],
      skus: [],
      vouchers: [],
      orders: [],
      addresses: [],
    };
  }
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { tokens: {}, users: {}, categories: [], products: [], skus: [], vouchers: [], orders: [], addresses: [] };
  }
}

export function saveState(state) {
  if (CONFIG.dryRun) return;
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}
