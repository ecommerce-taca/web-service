import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatPhoneDisplay,
  toBackendPhone,
  isValidVietnamesePhone,
  VN_PHONE_ERROR_MESSAGE,
} from '../shared/utils/phone.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Mobile UX: formatPhoneDisplay converts +84 to leading 0 while toBackendPhone keeps +84 for BE', () => {
  assert.equal(formatPhoneDisplay('+84909123456'), '0909123456');
  assert.equal(formatPhoneDisplay('84909123456'), '0909123456');
  assert.equal(formatPhoneDisplay('0909123456'), '0909123456');
  assert.equal(toBackendPhone('0909123456'), '+84909123456');
});

test('Phone validation matches BE IdentityNormalizer (+84 with 03/05/07/08/09 prefixes) and clear message', () => {
  assert.equal(
    VN_PHONE_ERROR_MESSAGE,
    'Số điện thoại phải có 10 chữ số và bắt đầu bằng 03, 05, 07, 08 hoặc 09.'
  );
  for (const valid of ['0912345678', '0345678912', '0781234567', '0512345678', '0812345678', '+84912345678']) {
    assert.equal(isValidVietnamesePhone(valid), true, `Expected valid phone: ${valid}`);
    assert.match(toBackendPhone(valid), /^\+84(?:3|5|7|8|9)\d{8}$/);
  }
  for (const invalid of ['0123456789', '+84123456789', '0212345678', '091234567', '09123456789']) {
    assert.equal(isValidVietnamesePhone(invalid), false, `Expected invalid phone: ${invalid}`);
  }
});

test('Mobile UX: Profile, Addresses, Checkout, and Account screens use formatPhoneDisplay', () => {
  const files = [
    'mobile/app/account/profile.jsx',
    'mobile/app/account/addresses.jsx',
    'mobile/app/checkout.jsx',
    'mobile/app/(tabs)/account.jsx',
    'mobile/app/account/order/[id].jsx',
  ];
  for (const rel of files) {
    assert.match(read(rel), /formatPhoneDisplay/, `Expected formatPhoneDisplay in ${rel}`);
  }
});

test('Mobile UX: Profile screen uses DateOfBirthPickerModal instead of raw YYYY-MM-DD text input', () => {
  const profileSrc = read('mobile/app/account/profile.jsx');
  const pickerSrc = read('mobile/src/components/ui/DateOfBirthPickerModal.jsx');
  assert.match(profileSrc, /DateOfBirthPickerModal/);
  assert.doesNotMatch(profileSrc, /Ngày sinh \(YYYY-MM-DD\)/);
  assert.match(pickerSrc, /Chọn ngày sinh/);
  assert.match(pickerSrc, /Thập niên/);
});

test('Mobile UX: Order Detail and Orders list do not show raw #ORD code as primary title', () => {
  const orderDetailSrc = read('mobile/app/account/order/[id].jsx');
  const ordersTabSrc = read('mobile/app/(tabs)/orders.jsx');
  assert.doesNotMatch(orderDetailSrc, /Đơn #\{order\.orderNumber\}/);
  assert.doesNotMatch(ordersTabSrc, /Đơn #\{order\.orderNumber\}/);
});
