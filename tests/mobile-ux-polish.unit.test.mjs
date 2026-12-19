import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatPhoneDisplay, toBackendPhone } from '../shared/utils/phone.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Mobile UX: formatPhoneDisplay converts +84 to leading 0 while toBackendPhone keeps +84 for BE', () => {
  assert.equal(formatPhoneDisplay('+84909123456'), '0909123456');
  assert.equal(formatPhoneDisplay('84909123456'), '0909123456');
  assert.equal(formatPhoneDisplay('0909123456'), '0909123456');
  assert.equal(toBackendPhone('0909123456'), '+84909123456');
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
