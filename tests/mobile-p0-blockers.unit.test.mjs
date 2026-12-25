import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { persistAuthSession } from '../mobile/src/providers/auth-session.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');
const require = createRequire(import.meta.url);

test('[MOB-P0-01] mobile/app.json registers expo-image-picker, expo-document-picker, expo-build-properties & NSPhotoLibraryUsageDescription and app.config.js enforces production HTTPS', () => {
  const appJson = JSON.parse(readRepoFile('mobile/app.json'));
  const plugins = appJson.expo?.plugins || [];

  assert.ok(
    appJson.expo?.ios?.infoPlist?.NSPhotoLibraryUsageDescription,
    'Missing NSPhotoLibraryUsageDescription in ios.infoPlist'
  );
  assert.ok(
    plugins.some((p) => Array.isArray(p) && p[0] === 'expo-image-picker'),
    'Missing expo-image-picker plugin in app.json'
  );
  assert.ok(
    plugins.some((p) => p === 'expo-document-picker' || (Array.isArray(p) && p[0] === 'expo-document-picker')),
    'Missing expo-document-picker plugin in app.json'
  );
  const buildPropsPlugin = plugins.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
  assert.ok(buildPropsPlugin, 'Missing expo-build-properties plugin in app.json');
  assert.equal(buildPropsPlugin[1]?.android?.usesCleartextTraffic, false);

  const dynamicConfig = require(path.join(ROOT, 'mobile/app.config.js'));
  const prevProfile = process.env.EAS_BUILD_PROFILE;
  const prevEnv = process.env.APP_ENV;
  try {
    process.env.EAS_BUILD_PROFILE = 'production';
    delete process.env.APP_ENV;
    const prodOut = dynamicConfig({ config: { plugins: ['expo-router'] } });
    const prodBuildProps = prodOut.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
    assert.ok(prodBuildProps, 'app.config.js must upsert expo-build-properties when missing');
    assert.equal(prodBuildProps[1].android.usesCleartextTraffic, false);

    process.env.EAS_BUILD_PROFILE = 'development';
    const devOut = dynamicConfig({ config: appJson.expo });
    const devBuildProps = devOut.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
    assert.equal(devBuildProps[1].android.usesCleartextTraffic, true);
  } finally {
    if (prevProfile === undefined) delete process.env.EAS_BUILD_PROFILE;
    else process.env.EAS_BUILD_PROFILE = prevProfile;
    if (prevEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevEnv;
  }
});

test('[MOB-P0-02] mobile/app/account/wishlist.jsx passes onToggleWishlist without nested 48.5% width wrapper', () => {
  const src = readRepoFile('mobile/app/account/wishlist.jsx');
  assert.match(src, /onToggleWishlist=\{\(\) => handleToggle\(product\)\}/);
  assert.doesNotMatch(src, /onToggleLike=/);
  assert.doesNotMatch(src, /style=\{\{\s*width:\s*'48\.5%'\s*\}\}/);
});

test('[MOB-P0-03] AuthProvider.updateUser computes mergedUser synchronously from userRef before persisting to SecureStore', () => {
  const src = readRepoFile('mobile/src/providers/AuthProvider.jsx');
  assert.match(src, /const mergedUser = userRef\.current \? \{ \.\.\.userRef\.current, \.\.\.patch \} : \{ \.\.\.patch \};/);
  assert.match(src, /await tokenStorage\.setUser\(mergedUser\);/);
  assert.doesNotMatch(src, /let mergedUser = null;\s*setUser\(/);
});

test('[MOB-P0-04] Cross-account session isolation clears stale refresh token, search history, cart & reviews caches on account switch', async () => {
  const storageSrc = readRepoFile('mobile/src/lib/storage.js');
  assert.match(storageSrc, /else if \(refreshToken === null\)/);
  assert.match(storageSrc, /STORAGE_KEYS\.SEARCH_HISTORY/);
  assert.match(storageSrc, /clearAccountCaches/);

  const calls = { setTokens: [], clearedCaches: 0, queryCleared: 0 };
  const fakeTokenStorage = {
    setTokens: async (tokens) => {
      calls.setTokens.push(tokens);
    },
    setUser: async () => {},
    clearAccountCaches: async () => {
      calls.clearedCaches += 1;
    },
  };
  const fakeAppStorage = { setJSON: async () => {} };
  const fakeQueryClient = {
    clear: () => {
      calls.queryCleared += 1;
    },
  };

  await persistAuthSession({
    session: {
      user: { id: 'user-b', email: 'b@taca.vn' },
      accessToken: 'acc-b',
      // No refreshToken in session B -> must pass null to erase stale Account A refresh token
    },
    tokenStorage: fakeTokenStorage,
    appStorage: fakeAppStorage,
    authApi: { getCurrentUser: async () => null },
    lastAccountKey: 'taca_last_account',
    queryClient: fakeQueryClient,
    previousScopeKey: 'user-a',
  });

  assert.deepEqual(calls.setTokens[0], { accessToken: 'acc-b', refreshToken: null });
  assert.equal(calls.clearedCaches, 1);
  assert.equal(calls.queryCleared, 1);
});

test('[MOB-P0-05] VNPAY payment screen removes decorative fake QR, handles missing paymentUrl & missing paymentId honestly', () => {
  const src = readRepoFile('mobile/app/payment/vnpay.jsx');
  assert.doesNotMatch(src, /<QrCode/);
  assert.doesNotMatch(src, /Mã GD: \{paymentId\}/);
  assert.match(src, /!paymentId \?/);
  assert.match(src, /Liên kết cổng VNPAY của phiên cũ không thể mở lại sau khi đóng/);
  assert.match(src, /Quay lại chi tiết đơn hàng/);
});
