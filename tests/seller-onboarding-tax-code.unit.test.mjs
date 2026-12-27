import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  sanitizeTaxCodeInput,
  isValidTaxCode,
  isMaskedTaxCode,
  maskTaxCode,
  validateOnboardingTaxCode,
  buildOnboardingProfilePayload,
  isProfileUnchanged,
} from '../apps/seller/src/features/onboarding/utils/taxCode.js';
import { getFieldErrors, getSafeErrorMessage } from '../shared/utils/error-normalizer.js';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { updateOnboardingProfile } = await import('../apps/seller/src/services/seller-shop.api.js');

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

test('taxCode helpers strictly validate 10-14 digits and reject masked placeholders', () => {
  assert.equal(sanitizeTaxCodeInput('0312-345.678abc99999'), '03123456789999');
  assert.equal(isValidTaxCode('0312345678'), true);
  assert.equal(isValidTaxCode('03123456789012'), true);
  assert.equal(isValidTaxCode('031234567'), false);
  assert.equal(isValidTaxCode('031234567890123'), false);
  assert.equal(isValidTaxCode('**********9999'), false);
  assert.equal(isValidTaxCode('9999'), false);
  assert.equal(isMaskedTaxCode('**********9999'), true);
  assert.equal(isMaskedTaxCode('031*****78'), true);
  assert.equal(isMaskedTaxCode('0312345678'), false);
  assert.equal(maskTaxCode('03123456789999'), '**********9999');
});

test('Case A: saved masked tax code passes validation without requiring re-entry and omits tax_code from payload', () => {
  const result = validateOnboardingTaxCode({
    taxCode: '',
    taxCodeMasked: '**********9999',
    isEditingTaxCode: false,
  });
  assert.deepEqual(result, { ok: true, taxCodeToSend: undefined });

  const payload = buildOnboardingProfilePayload({
    name: 'Taca Shop',
    business_name: 'CÔNG TY TNHH TACA',
    tax_code: '**********9999',
    description: 'Shop demo',
  });
  assert.equal('tax_code' in payload, false);
  assert.equal(payload.name, 'Taca Shop');
});

test('Case B: missing tax code remains strictly required with 10-14 digits', () => {
  const emptyResult = validateOnboardingTaxCode({
    taxCode: '',
    taxCodeMasked: '',
    isEditingTaxCode: false,
  });
  assert.equal(emptyResult.ok, false);
  assert.match(emptyResult.error, /10–14 chữ số/);

  const shortResult = validateOnboardingTaxCode({
    taxCode: '12345',
    taxCodeMasked: '',
    isEditingTaxCode: false,
  });
  assert.equal(shortResult.ok, false);
  assert.match(shortResult.error, /10 đến 14 chữ số/);
});

test('Change flow: editing saved tax code validates replacement and sends only valid new digits', () => {
  const emptyEdit = validateOnboardingTaxCode({
    taxCode: '',
    taxCodeMasked: '**********9999',
    isEditingTaxCode: true,
  });
  assert.equal(emptyEdit.ok, false);
  assert.match(emptyEdit.error, /Hủy thay đổi/);

  const maskedEdit = validateOnboardingTaxCode({
    taxCode: '**********9999',
    taxCodeMasked: '**********9999',
    isEditingTaxCode: true,
  });
  assert.equal(maskedEdit.ok, false);

  const validEdit = validateOnboardingTaxCode({
    taxCode: '0318429081',
    taxCodeMasked: '**********9999',
    isEditingTaxCode: true,
  });
  assert.deepEqual(validEdit, { ok: true, taxCodeToSend: '0318429081' });

  const payload = buildOnboardingProfilePayload({
    name: 'Taca Shop',
    business_name: 'CÔNG TY TNHH TACA',
    tax_code: validEdit.taxCodeToSend,
    description: 'Updated',
  });
  assert.equal(payload.tax_code, '0318429081');
});

test('updateOnboardingProfile live call never sends masked placeholder or truncated digits', async () => {
  const originalPut = apiClient.put;
  const sentPayloads = [];
  apiClient.put = async (url, body) => {
    sentPayloads.push({ url, body });
    return { data: { step: 'PROFILE', completed: true } };
  };

  try {
    await updateOnboardingProfile({
      name: 'Shop A',
      business_name: 'Corp A',
      tax_code: '**********9999',
      description: 'desc',
    });
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].url, '/seller/onboarding/profile');
    assert.equal('tax_code' in sentPayloads[0].body, false);

    await updateOnboardingProfile({
      name: 'Shop A',
      business_name: 'Corp A',
      tax_code: '0318429081',
      description: 'desc',
    });
    assert.equal(sentPayloads[1].body.tax_code, '0318429081');
  } finally {
    apiClient.put = originalPut;
  }
});

test('PROFILE_INVALID, validation field errors, and unknown/server errors follow shared error-normalizer + error-registry standard', () => {
  assert.equal(
    isProfileUnchanged(
      { name: 'Shop A ', business_name: 'Corp A', description: 'hi' },
      { name: 'Shop A', business_name: 'Corp A', description: 'hi' }
    ),
    true
  );
  assert.equal(
    isProfileUnchanged(
      { name: 'Shop B', business_name: 'Corp A', description: 'hi' },
      { name: 'Shop A', business_name: 'Corp A', description: 'hi' }
    ),
    false
  );

  // PROFILE_INVALID uses registry message, never raw backend text or error code
  const profileInvalidErr = {
    response: {
      status: 400,
      data: {
        error: {
          code: 'PROFILE_INVALID',
          message: 'Thông tin hồ sơ chưa đúng.',
          trace_id: 'trace-123',
        },
      },
    },
  };
  const safeMsg = getSafeErrorMessage(profileInvalidErr, 'Lỗi khi lưu hồ sơ gian hàng.');
  assert.equal(safeMsg, 'Thông tin hồ sơ không hợp lệ. Vui lòng kiểm tra lại các trường đã nhập.');
  assert.doesNotMatch(safeMsg, /PROFILE_INVALID|Backend|trace-123|Thông tin hồ sơ chưa đúng/);
  assert.deepEqual(getFieldErrors(profileInvalidErr), {});

  // Explicit field-level validation details are extracted and sanitized
  const fieldValidationErr = {
    response: {
      status: 400,
      data: {
        error: {
          code: 'PROFILE_INVALID',
          message: 'Thông tin hồ sơ chưa đúng.',
          details: [
            { field: 'name', message: 'Tên gian hàng phải tối thiểu 3 ký tự.' },
            { field: 'tax_code', message: 'JDBC SQLSTATE 42P01 leak' },
          ],
        },
      },
    },
  };
  assert.deepEqual(getFieldErrors(fieldValidationErr), {
    name: 'Tên gian hàng phải tối thiểu 3 ký tự.',
    tax_code: 'Giá trị không hợp lệ.',
  });

  // 500 server error uses safe fallback and never leaks internal exception text
  const serverErr = {
    response: {
      status: 500,
      data: { error: { code: 'INTERNAL_ERROR', message: 'NullPointerException at Foo.java:42' } },
    },
  };
  const serverMsg = getSafeErrorMessage(serverErr, 'Lỗi khi lưu hồ sơ gian hàng.');
  assert.equal(serverMsg, 'Lỗi khi lưu hồ sơ gian hàng.');
  assert.doesNotMatch(serverMsg, /NullPointerException|Foo\.java|500/);
});

test('ProfileStep and OnboardingPage avoid empty required input and custom PROFILE_INVALID handling', () => {
  const profileStep = readRepoFile('apps/seller/src/features/onboarding/components/steps/ProfileStep.jsx');
  assert.match(profileStep, /const showTaxInput = !hasSavedTaxCode \|\| isEditingTaxCode;/);
  assert.match(profileStep, /Mã số thuế đã được lưu trước đó\. Bạn không cần nhập lại nếu không có thay đổi\./);
  assert.match(profileStep, /Thay đổi mã số thuế/);
  assert.doesNotMatch(profileStep, /placeholder=\{profileForm\.tax_code_masked/);

  const onboardingPage = readRepoFile('apps/seller/src/features/onboarding/pages/OnboardingPage.jsx');
  assert.match(onboardingPage, /validateOnboardingTaxCode/);
  assert.match(onboardingPage, /getSafeErrorMessage\(err, 'Lỗi khi lưu hồ sơ gian hàng\.'\)/);
  assert.match(onboardingPage, /getFieldErrors\(err\)/);
  assert.match(onboardingPage, /<AlertBanner/);
  assert.doesNotMatch(onboardingPage, /PROFILE_INVALID|isBackendTaxCodeRequiredError|Backend hiện yêu cầu/);
  assert.doesNotMatch(onboardingPage, /tax_code:\s*cleanTax\s*\|\|\s*profileForm\.tax_code/);
});
