import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assert, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';
import { DIVERSE_CATEGORIES } from '../data/categories.mjs';
import { DIVERSE_PRODUCTS } from '../data/products.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('03-product-catalog');

  await ensureRoleToken(client, state, 'admin');
  await ensureRoleToken(client, state, 'seller', { allowSignup: true });

  const categoryMap = new Map();

  await runner.test('Seed 7 danh mục đa ngành hàng (Điện tử, Thời trang, Mỹ phẩm, Gia dụng, Sách, Thể thao, Thực phẩm)', async () => {
    const existingRes = await client.get('/categories');
    const existingList = Array.isArray(existingRes.data)
      ? existingRes.data
      : existingRes.data?.items || [];

    for (const cat of existingList) {
      const slug = cat.slug || '';
      const id = cat.category_id || cat.id;
      if (slug && id) categoryMap.set(slug, id);
    }

    for (const cat of DIVERSE_CATEGORIES) {
      if (categoryMap.has(cat.slug)) continue;
      if (!client.getToken('admin') && !CONFIG.dryRun) continue;

      const res = await client.post(
        '/admin/catalog/categories',
        {
          parent_id: null,
          name: cat.name,
          slug: cat.slug,
          sort_order: cat.sort_order,
          tax_rate_bps: cat.tax_rate_bps,
        },
        { role: 'admin' }
      );
      if (res.ok) {
        const createdId = res.data?.category_id || res.data?.id || `dry-${cat.key}`;
        categoryMap.set(cat.slug, createdId);
      }
    }

    state.categories = Array.from(categoryMap.entries()).map(([slug, id]) => ({ slug, id }));
    if (!CONFIG.dryRun) {
      assert(categoryMap.size > 0, 'Không có danh mục nào trong hệ thống');
    }
  });

  await runner.test('Seed 15 sản phẩm tổng hợp đa ngành hàng + SKU matrix + Publish', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller để tạo sản phẩm');

    const sellerListRes = await client.get('/seller/products', {
      role: 'seller',
      params: { page: 1, size: 100 },
    });
    const existingSellerProducts = Array.isArray(sellerListRes.data)
      ? sellerListRes.data
      : sellerListRes.data?.items || [];
    const existingBySlug = new Map(
      existingSellerProducts.map((p) => [p.slug || p.spu_code, p])
    );

    const seededProducts = [];
    const seededSkus = [];

    for (const item of DIVERSE_PRODUCTS) {
      const catDef = DIVERSE_CATEGORIES.find((c) => c.key === item.categoryKey);
      const categoryId = catDef ? categoryMap.get(catDef.slug) : null;

      const existing = existingBySlug.get(item.slug) || existingBySlug.get(item.spu_code) || null;
      let productId = existing?.product_id || existing?.id || null;
      let version = existing?.version || 1;
      const existingStatus = String(existing?.status || '').toUpperCase();

      if (!productId) {
        const createRes = await client.post(
          '/seller/products',
          {
            title: item.title,
            slug: item.slug,
            brand: item.brand,
            description: item.description,
            price_summary: {
              base_price: item.base_price,
              sale_price: item.base_price,
              currency: 'VND',
            },
          },
          { role: 'seller' }
        );
        assertOk(createRes, `POST /seller/products (${item.spu_code})`);
        productId = createRes.data?.product_id || createRes.data?.id || `dry-${item.spu_code}`;
        version = Number(createRes.data?.version) || 1;
      }

      if (categoryId) {
        const catRes = await client.put(
          `/seller/products/${productId}/categories`,
          {
            primary_category_id: categoryId,
            secondary_category_ids: [],
            version,
          },
          { role: 'seller' }
        );
        version = Number(catRes.data?.version) || version + 1;
      }

      const skuBody = {
        attribute_definitions: (item.attribute_definitions || []).map((def) => ({
          key: def.key,
          label: def.label,
          type: 'ENUM',
          is_variant_dimension: true,
          allowed_values: def.allowed_values || def.values || ['Default'],
        })),
        skus: item.skus.map((s) => ({
          seller_sku: s.sku_code,
          attributes: s.attributes,
          price_override: s.price_override,
          status: 'ACTIVE',
        })),
        version,
      };
      const skuRes = await client.put(`/seller/products/${productId}/skus`, skuBody, {
        role: 'seller',
      });
      if (skuRes.ok) {
        version = Number(skuRes.data?.version) || version + 1;
      }
      if (skuRes.ok && Array.isArray(skuRes.data?.skus)) {
        for (const s of skuRes.data.skus) {
          seededSkus.push({
            product_id: productId,
            sku_id: s.sku_id || s.id,
            sku_code: s.seller_sku || s.sku_code,
            price: s.price_override || item.base_price,
          });
        }
      }

      // Publish sản phẩm nếu chưa ở trạng thái ACTIVE
      if (existingStatus !== 'ACTIVE') {
        await client.post(
          `/seller/products/${productId}/publish`,
          { version },
          { role: 'seller' }
        );
      }

      seededProducts.push({
        id: productId,
        spu_code: item.spu_code,
        categoryKey: item.categoryKey,
        title: item.title,
      });
    }

    state.products = seededProducts;
    if (seededSkus.length > 0) state.skus = seededSkus;
    assert(seededProducts.length === DIVERSE_PRODUCTS.length, 'Số lượng SPU seed không khớp');
  });

  if (!CONFIG.seedOnly) {
    await runner.test('GET /products — kiểm tra danh sách sản phẩm công khai đa ngành hàng', async () => {
      const res = await client.get('/products', { params: { page: 1, size: 20 } });
      assertOk(res, 'GET /products');
    });

    await runner.test('GET /products/{productId} — kiểm tra chi tiết SPU vừa seed', async () => {
      const firstProduct = state.products?.[0];
      if (!firstProduct && !CONFIG.dryRun) skip('Chưa có productId để kiểm tra');
      const res = await client.get(`/products/${firstProduct?.id || 'prd-demo'}`);
      assertOk(res, 'GET /products/{productId}');
    });

    await runner.test('GET /admin/catalog/products — Admin kiểm duyệt danh mục sản phẩm', async () => {
      if (!client.getToken('admin')) skip('Chưa có token Admin');
      const res = await client.get('/admin/catalog/products', {
        role: 'admin',
        params: { page: 1, size: 20 },
      });
      assertOk(res, 'GET /admin/catalog/products');
    });
  }

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
