import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assertOk } from '../lib/assert.mjs';
import { loadState, saveState } from '../lib/config.mjs';

const SEARCH_KEYWORDS = [
  'áo sơ mi linen',
  'serum vitamin c',
  'nồi chiên không dầu',
  'thảm tập yoga',
  'cà phê arabica',
  'tư duy phản biện',
  'sony wh-1000xm5',
];

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('05-search');

  await runner.test('GET /search/suggest — gợi ý từ khóa đa ngành hàng', async () => {
    for (const prefix of ['áo sơ mi', 'serum', 'cà phê', 'nồi chiên']) {
      const res = await client.get('/search/suggest', { params: { prefix, limit: 5 } });
      assertOk(res, `GET /search/suggest?prefix=${prefix}`);
    }
  });

  await runner.test('GET /products/search — tìm kiếm toàn văn nhiều ngành hàng', async () => {
    for (const q of SEARCH_KEYWORDS) {
      const res = await client.get('/products/search', {
        params: { q, page: 1, size: 10 },
      });
      assertOk(res, `GET /products/search?q=${q}`);
    }
  });

  await runner.test('GET /products/search — kiểm tra lọc khoảng giá & sắp xếp', async () => {
    const res = await client.get('/products/search', {
      params: {
        min_price: 150000,
        max_price: 2000000,
        sort: 'price_asc',
        page: 1,
        size: 12,
      },
    });
    assertOk(res, 'GET /products/search (facet filter)');
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
