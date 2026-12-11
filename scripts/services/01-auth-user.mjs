import { fileURLToPath } from 'node:url';
import { ApiClient } from '../lib/client.mjs';
import { ServiceRunner, assert, assertOk, skip } from '../lib/assert.mjs';
import { CONFIG, loadState, saveState } from '../lib/config.mjs';
import { ensureRoleToken } from '../lib/auth-helper.mjs';

export async function run(ctx = {}) {
  const client = ctx.client || new ApiClient();
  const state = ctx.state || loadState();
  const runner = new ServiceRunner('01-auth-user');

  await runner.test('Buyer signin / signup & token issuance', async () => {
    const token = await ensureRoleToken(client, state, 'buyer', { allowSignup: true });
    assert(token, 'Không lấy được access_token cho Buyer (kiểm tra email verified hoặc credentials)');
  });

  await runner.test('Seller signin & token issuance', async () => {
    const token = await ensureRoleToken(client, state, 'seller', { allowSignup: true });
    if (!token) skip('Tài khoản Seller chưa sẵn sàng hoặc chưa verify email');
  });

  await runner.test('Admin signin & token issuance', async () => {
    const token = await ensureRoleToken(client, state, 'admin');
    if (!token) skip('Tài khoản Admin chưa cấu hình hoặc chưa tồn tại');
  });

  await runner.test('GET /users/me — lấy hồ sơ Buyer', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const res = await client.get('/users/me', { role: 'buyer' });
    assertOk(res, 'GET /users/me');
    if (!CONFIG.dryRun) {
      assert(res.data?.id || res.data?.email, 'Profile thiếu id/email');
    }
  });

  await runner.test('GET /locations/vn/provinces — danh sách tỉnh/thành VN', async () => {
    const res = await client.get('/locations/vn/provinces');
    assertOk(res, 'GET /locations/vn/provinces');
    if (!CONFIG.dryRun && Array.isArray(res.data) && res.data.length > 0) {
      const firstCode = res.data[0].code || res.data[0].id;
      if (firstCode) {
        const wardsRes = await client.get(`/locations/vn/provinces/${firstCode}/wards`);
        assertOk(wardsRes, 'GET wards');
      }
    }
  });

  await runner.test('POST & GET /users/me/addresses — tạo địa chỉ giao hàng test', async () => {
    if (!client.getToken('buyer')) skip('Chưa có token Buyer');
    const listRes = await client.get('/users/me/addresses', { role: 'buyer' });
    assertOk(listRes, 'GET /users/me/addresses');

    const existing = Array.isArray(listRes.data) ? listRes.data : listRes.data?.items || [];
    if (existing.length > 0 && !CONFIG.dryRun) {
      state.addresses = existing;
      return;
    }

    const createRes = await client.post(
      '/users/me/addresses',
      {
        recipient_name: CONFIG.accounts.buyer.full_name,
        phone: CONFIG.accounts.buyer.phone,
        province_name: 'Thành phố Hồ Chí Minh',
        ward_name: 'Phường Bến Nghé',
        street_address: '28 Đường Nguyễn Huệ',
        is_default: true,
        label: 'Nhà riêng',
      },
      { role: 'buyer' }
    );
    assertOk(createRes, 'POST /users/me/addresses');
    if (createRes.data?.id) {
      state.addresses = [createRes.data];
    }
  });

  await runner.test('POST /users/register-seller & GET /seller/shop — kiểm tra hồ sơ Shop', async () => {
    if (!client.getToken('seller')) skip('Chưa có token Seller');
    const shopRes = await client.get('/seller/shop', { role: 'seller' });
    if (shopRes.ok && (shopRes.data?.id || shopRes.data?.shop?.id)) {
      state.shop = shopRes.data?.shop || shopRes.data;
      return;
    }

    const regRes = await client.post(
      '/users/register-seller',
      {
        name: 'Taca Multi-Category Flagship',
        business_name: 'Công ty TNHH Thương Mại Taca',
        tax_code: '0312345678',
        slug: 'taca-multi-category-flagship',
        description: 'Gian hàng tổng hợp đa ngành hàng chính hãng: Thời trang, Gia dụng, Mỹ phẩm, Sách, Điện tử.',
      },
      { role: 'seller' }
    );
    if (!regRes.ok && regRes.status === 409) return;
    assertOk(regRes, 'POST /users/register-seller');
    state.shop = regRes.data?.shop || regRes.data;
  });

  if (!ctx.shared) saveState(state);
  return runner.summary();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = await run();
  process.exit(summary.failed > 0 ? 1 : 0);
}
