# Mobile UX & Release Checklist

1. **Phone Formatting**:
   - Display (`addresses.jsx`, `profile.jsx`, `checkout.jsx`, `account.jsx`, `order/[id].jsx`): `formatPhoneDisplay(phone)` -> `0909123456`.
   - API Submit (`auth.api.js`, `account-mapper.js`): `toBackendPhone(phone)` -> `+84909123456`.
2. **Checkout & Orders**:
   - Manual voucher validation uses `GET /vouchers/validate` and handles `AMBIGUOUS_CODE` (`candidates[]`).
   - `RETRY_LATER` passes `checkoutGroupId` to `/payment/result` and supports `GET /checkout/{checkoutGroupId}/status`.
   - Invoice card distinguishes `409 ORDER_INVOICE_NOT_READY` (info) from network/5xx errors (shows `Thử lại` button) and supports `GET /orders/{id}/invoice/pdf`.
3. **No Dead/Fake Actions**:
   - Do not show fake chat connection toasts when realtime chat UI is not mounted; link to real `/shop/[id]` instead.
4. **Release Hygiene (`mobile/app.json`)**:
   - `expo.android.usesCleartextTraffic` must not be `true`.
   - Configure `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_USE_MOCK=false` in EAS production profiles.
