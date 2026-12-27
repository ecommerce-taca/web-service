import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const {
  parseOtpAuthUri,
  getRemainingSeconds,
  formatRemainingTime,
} = await import('../apps/admin/src/components/common/mfaSetupHelpers.js');
const { setup2FA, verify2FA } = await import('../apps/admin/src/services/admin-auth.api.js');

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

describe('Admin MFA TOTP URI parsing & expiration helpers', () => {
  const BE_URI =
    'otpauth://totp/Taca%20Marketplace:admin%40taca.vn?secret=JBSWY3DPEHPK3PXP&issuer=Taca%20Marketplace&algorithm=SHA1&digits=6&period=30';

  it('parses a valid BE otpauth_uri using URL API without altering it', () => {
    const parsed = parseOtpAuthUri(BE_URI);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.uri, BE_URI);
    assert.equal(parsed.secret, 'JBSWY3DPEHPK3PXP');
    assert.equal(parsed.issuer, 'Taca Marketplace');
    assert.equal(parsed.algorithm, 'SHA1');
    assert.equal(parsed.digits, '6');
    assert.equal(parsed.period, '30');
  });

  it('rejects malformed, missing, non-totp, or secret-less URIs safely without throwing', () => {
    const invalidInputs = [
      null,
      undefined,
      '',
      '   ',
      'not-a-uri',
      'https://example.com/totp?secret=JBSWY3DPEHPK3PXP',
      'otpauth://hotp/Taca:admin@taca.vn?secret=JBSWY3DPEHPK3PXP',
      'otpauth://totp/Taca:admin@taca.vn?issuer=Taca',
      'otpauth://totp/Taca:admin@taca.vn?secret=INVALID!@#',
    ];
    for (const input of invalidInputs) {
      const parsed = parseOtpAuthUri(input);
      assert.equal(parsed.valid, false, `Expected invalid for input: ${String(input)}`);
      assert.equal(parsed.secret, '');
      assert.equal(parsed.uri, '');
    }
  });

  it('computes remaining seconds strictly from expires_at and never guesses when missing', () => {
    const now = Date.parse('2026-12-27T11:00:00.000Z');
    assert.equal(getRemainingSeconds('2026-12-27T11:05:00.000Z', now), 300);
    assert.equal(getRemainingSeconds('2026-12-27T11:00:30.200Z', now), 31);
    assert.equal(getRemainingSeconds('2026-12-27T10:59:59.000Z', now), 0);
    assert.equal(getRemainingSeconds(null, now), null);
    assert.equal(getRemainingSeconds(undefined, now), null);
    assert.equal(getRemainingSeconds('', now), null);
    assert.equal(getRemainingSeconds('invalid-date', now), null);
  });

  it('formats remaining seconds as mm:ss', () => {
    assert.equal(formatRemainingTime(300), '05:00');
    assert.equal(formatRemainingTime(65), '01:05');
    assert.equal(formatRemainingTime(0), '00:00');
    assert.equal(formatRemainingTime(-10), '00:00');
    assert.equal(formatRemainingTime(null), '');
  });
});

describe('Admin MFA setup2FA mock compatibility & enroll verify contract', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('taca_mock_mode', 'true');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('mock setup2FA returns otpauth_uri matching BE SHA1/6/30 config and expires_at', async () => {
    const res = await setup2FA();
    const data = res?.data;
    assert.ok(data?.setup_id);
    assert.equal(data?.issuer, 'Taca Marketplace');
    assert.ok(data?.expires_at);
    const parsed = parseOtpAuthUri(data?.otpauth_uri);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.issuer, 'Taca Marketplace');
    assert.equal(parsed.algorithm, 'SHA1');
    assert.equal(parsed.digits, '6');
    assert.equal(parsed.period, '30');
    assert.ok(getRemainingSeconds(data.expires_at) > 0);
  });

  it('mock verify2FA ENROLL returns ENABLED status and recovery_codes', async () => {
    const res = await verify2FA({
      purpose: 'ENROLL',
      setup_id: 'setup-mock-1',
      method: 'TOTP',
      code: '123456',
    });
    assert.equal(res?.data?.status, 'ENABLED');
    assert.equal(res?.data?.verified, true);
    assert.ok(Array.isArray(res?.data?.recovery_codes));
    assert.ok(res.data.recovery_codes.length > 0);
  });
});

describe('Admin2FASetupModal security, QR rendering, and lifecycle checks', () => {
  const modalSource = readRepoFile('apps/admin/src/components/common/Admin2FASetupModal.jsx');
  const adminPkg = JSON.parse(readRepoFile('apps/admin/package.json'));

  it('installs qrcode.react in @taca/admin and renders QRCodeSVG locally without external services', () => {
    assert.ok(adminPkg.dependencies?.['qrcode.react'], 'qrcode.react must be declared in @taca/admin');
    assert.match(modalSource, /import\s*\{\s*QRCodeSVG\s*\}\s*from\s*'qrcode\.react'/);
    assert.match(modalSource, /<QRCodeSVG[\s\S]*value=\{parsedOtp\.uri\}/);
    assert.match(modalSource, /bg-white\s+p-3/);
    assert.equal(/chart\.googleapis\.com|api\.qrserver\.com|quickchart\.io/i.test(modalSource), false);
  });

  it('uses URL-based helper instead of regex extractSecret and hides manual secret by default', () => {
    assert.equal(/extractSecret/.test(modalSource), false);
    assert.match(modalSource, /parseOtpAuthUri\(setupData\?\.otpauth_uri\)/);
    assert.match(modalSource, /useState\(false\);\s*\/\/|const \[showManualSecret, setShowManualSecret\] = useState\(false\)/);
    assert.match(modalSource, /Không thể quét mã QR\?/);
    assert.match(modalSource, /aria-expanded=\{showManualSecret\}/);
    assert.match(modalSource, /showManualSecret && parsedOtp\.secret/);
  });

  it('never logs or persists setupData/otpauth_uri/secret in browser storage', () => {
    assert.equal(/console\.(log|info|warn|error)\([^)]*(otpauth|secret|setupData)/i.test(modalSource), false);
    assert.equal(/(localStorage|sessionStorage)\.setItem\([^)]*(otpauth|secret|setupData)/i.test(modalSource), false);
  });

  it('clears setupData on enroll success, close, reload, and unmount; cleans up timers', () => {
    assert.match(modalSource, /resetSensitiveState\(\);\s*\n\s*setRecoveryCodes\(codes\);/);
    assert.match(modalSource, /clearAllTimers/);
    assert.match(modalSource, /clearInterval\(intervalId\)/);
    assert.match(modalSource, /handleReloadSetup/);
    assert.match(modalSource, /Tạo mã QR mới/);
    assert.match(modalSource, /Lưu mã khôi phục \(Recovery Codes\)/);
    assert.match(modalSource, /handleDownloadRecoveryCodes/);
    assert.match(modalSource, /disabled=\{!canSubmitEnroll\}/);
    assert.match(modalSource, /disabled=\{isExpired \|\| !parsedOtp\.valid\}/);
    assert.match(
      modalSource,
      /Mở Google Authenticator hoặc Microsoft Authenticator, chọn thêm tài khoản và quét mã QR này\./
    );
  });
});
