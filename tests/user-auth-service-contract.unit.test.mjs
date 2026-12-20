import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { sha256Bytes, calculateFileSha256 } = await import('../shared/utils/file-hash.js');
const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { default: apiClient } = await import('../shared/utils/api-client.js');

const {
  LIVE_BANK_CATALOG,
  getAvailableBankCatalog,
  normalizeKycContentType,
} = await import('../apps/seller/src/services/seller-shop.api.js');

const {
  canAccessAdminPath,
  canReadSystemAuditLogs,
  requestStepUpChallenge,
} = await import('../apps/admin/src/services/admin-auth.api.js');

const {
  formatActionLabel,
  formatTargetType,
} = await import('../apps/admin/src/features/audit/utils/auditLog.adapter.js');

describe('User Auth Service BE Contract Alignment', () => {
  let originalPost;

  beforeEach(() => {
    storage.clear();
    originalPost = apiClient.post;
  });

  afterEach(() => {
    apiClient.post = originalPost;
    storage.clear();
  });

  it('computes deterministic FIPS 180-4 SHA-256 hex digest in pure-JS fallback and WebCrypto', async () => {
    const emptyHash = sha256Bytes(new Uint8Array(0));
    assert.equal(
      emptyHash,
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );

    const abcBytes = new TextEncoder().encode('abc');
    assert.equal(
      sha256Bytes(abcBytes),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );

    const fakeFile = {
      arrayBuffer: async () => abcBytes.buffer,
    };
    const fromFile = await calculateFileSha256(fakeFile);
    assert.equal(
      fromFile,
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('registers critical user-auth-service error codes in error-registry', () => {
    const requiredCodes = [
      'AUTH_MFA_REQUIRED',
      'RBAC_MFA_REQUIRED',
      'AUTH_MFA_ALREADY_ENABLED',
      'ADDRESS_DEFAULT_REQUIRED',
      'BANK_ACCOUNT_INVALID',
      'SHOP_INVALID_STATE',
      'KYC_DECISION_INVALID',
      'KYC_DOCUMENT_CHECKSUM_INVALID',
      'RBAC_INVALID_ROLE',
      'AUTH_GOOGLE_IDENTITY_LINKED',
      'AUTH_TAX_CODE_EXISTS',
    ];
    for (const code of requiredCodes) {
      const entry = lookupBusinessError(code);
      assert.ok(entry, `Missing user-auth-service error code: ${code}`);
      assert.ok(typeof entry.message === 'string' && entry.message.length > 10);
    }
  });

  it('restricts Seller Live bank catalog strictly to NCB and MOCK_BANK and normalizes KYC MIME types', () => {
    assert.deepEqual(
      LIVE_BANK_CATALOG.map((b) => b.code),
      ['NCB', 'MOCK_BANK']
    );
    const liveCatalog = getAvailableBankCatalog();
    assert.deepEqual(
      liveCatalog.map((b) => b.code),
      ['NCB', 'MOCK_BANK']
    );

    assert.equal(normalizeKycContentType('image/jpg', 'cccd.jpg'), 'image/jpeg');
    assert.equal(normalizeKycContentType('', 'gpdkkd.PDF'), 'application/pdf');
    assert.equal(normalizeKycContentType('application/octet-stream', 'front.png'), 'image/png');
    assert.equal(normalizeKycContentType('image/jpeg', 'back.jpeg'), 'image/jpeg');
  });

  it('aligns Admin route RBAC and System Audit access with BE V012__seed_rbac_baseline.sql', () => {
    const riskManager = { roles: ['RISK_MANAGER'] };
    const supportViewer = { roles: ['SUPPORT_VIEWER'] };
    const catalogAdmin = { roles: ['CATALOG_ADMIN'] };
    const financeOps = { roles: ['FINANCE_OPS'] };
    const superAdmin = { roles: ['SUPER_ADMIN'] };

    // KYC_READ: SUPER_ADMIN, RISK_MANAGER (NOT SUPPORT_VIEWER)
    assert.equal(canAccessAdminPath(riskManager, '/shops/kyc'), true);
    assert.equal(canAccessAdminPath(supportViewer, '/shops/kyc'), false);

    // ROLE_READ: SUPER_ADMIN, SUPPORT_VIEWER (NOT RISK_MANAGER)
    assert.equal(canAccessAdminPath(supportViewer, '/users/roles'), true);
    assert.equal(canAccessAdminPath(riskManager, '/users/roles'), false);

    // System Audit: SUPER_ADMIN, RISK_MANAGER, SUPPORT_VIEWER (NOT CATALOG_ADMIN / FINANCE_OPS)
    assert.equal(canReadSystemAuditLogs(superAdmin), true);
    assert.equal(canReadSystemAuditLogs(riskManager), true);
    assert.equal(canReadSystemAuditLogs(supportViewer), true);
    assert.equal(canReadSystemAuditLogs(catalogAdmin), false);
    assert.equal(canReadSystemAuditLogs(financeOps), false);
  });

  it('handles BE step-up/check 200 step_up_valid and 428 RBAC_MFA_REQUIRED without challenge_id', async () => {
    apiClient.post = async () => ({ data: { step_up_valid: true } });
    const validRes = await requestStepUpChallenge();
    assert.equal(validRes.already_verified, true);

    apiClient.post = async () => {
      const err = new Error('MFA enrollment required');
      err.response = {
        status: 428,
        data: { error: { code: 'RBAC_MFA_REQUIRED', details: null } },
      };
      throw err;
    };
    const enrollRes = await requestStepUpChallenge();
    assert.equal(enrollRes.already_verified, false);
    assert.equal(enrollRes.enrollment_required, true);
    assert.equal(enrollRes.challenge_id, null);

    apiClient.post = async () => {
      const err = new Error('Step-up required');
      err.response = {
        status: 428,
        data: {
          error: {
            code: 'RBAC_MFA_REQUIRED',
            details: { challenge_id: 'chl-123', methods: ['TOTP'] },
          },
        },
      };
      throw err;
    };
    const challengeRes = await requestStepUpChallenge();
    assert.equal(challengeRes.already_verified, false);
    assert.equal(challengeRes.enrollment_required, false);
    assert.equal(challengeRes.challenge_id, 'chl-123');
    assert.deepEqual(challengeRes.methods, ['TOTP']);
  });

  it('formats BE audit target_type KYC and actions KYC_REVIEW & USER_RESTORED in Vietnamese', () => {
    assert.equal(formatTargetType('KYC'), 'Hồ sơ KYC');
    assert.equal(formatActionLabel('KYC_REVIEW'), 'Thẩm định hồ sơ KYC');
    assert.equal(formatActionLabel('USER_RESTORED'), 'Khôi phục tài khoản');
  });
});
