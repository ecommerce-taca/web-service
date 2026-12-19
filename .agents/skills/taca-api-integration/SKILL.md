---
name: taca-api-integration
description: >-
  Use when creating or editing *.api.js services, connecting any of the 12 Taca
  Backend microservices through API Gateway (/api/v1), handling Idempotency-Key,
  optimistic locking (version), Step-Up MFA (428), HTTP 202 reconciliation, or
  the 4 mandatory UI states (Loading, Success, Empty, Error).
---

# Taca API Integration Skill

## 1. Mandatory Layering

```text
UI Component -> Custom Hook -> Feature API Service (*.api.js) -> shared/utils/api-client.js -> API Gateway (/api/v1)
```

- Never call `fetch()` or `axios` directly inside presentational components.
- Never hardcode internal microservice ports (`8081`..`809x`); route everything through `apiClient` (`/api/v1`).

## 2. Request & Header Protocol

- **Auth & Tracing**: `apiClient` attaches `Authorization: Bearer <JWT>`, `X-Request-ID`, and default `15000ms` timeout (`VITE_API_TIMEOUT`).
- **Idempotency-Key (UUID)**: Required on `/checkout`, `/cart/items`, `/seller/inventory/*/adjust`, `/seller/orders/bulk-accept`, `/orders/*/cancel`, and refund mutations. Preserve the key on retryable failures (`5xx`, timeout, `409 CHECKOUT_IN_PROGRESS`, `202 PENDING_RECONCILIATION`).
- **Step-Up MFA**: Handle `428` / `MFA_REQUIRED` and `already_verified: true` in Admin sensitive actions (KYC `APPROVED`/`NEEDS_INFO`/`REJECTED`, fee rules, refunds, vouchers). Never log raw Axios errors containing passwords/TOTP/tokens.
- **Optimistic Locking**: Send current `version` on SPU/SKU, Inventory, and Order Fulfill/Cancel updates; reload fresh data on `409 *_VERSION_CONFLICT`.
- **Binary & Async Flows**:
  - Buyer invoice PDF (`GET /orders/{id}/invoice/pdf`): request with `responseType: 'blob'` (Bearer token attached); handle `409 ORDER_INVOICE_NOT_READY`.
  - Checkout `RETRY_LATER`: poll/check via `GET /checkout/{checkoutGroupId}/status`.
  - Seller export: format `from`/`to` as ISO-8601 UTC (`toISOString()`).

## 3. Envelope, Mock Boundary & 4 UI States

- Standard BE envelope: `{ data, meta }` on success; `{ error: { code, message, details, trace_id } }` on failure. Unwrap consistently with `unwrapApiResponse()`.
- In Live mode (`VITE_USE_MOCK=false` / `EXPO_PUBLIC_USE_MOCK=false`), never read/write mock `localStorage` fallbacks or fabricate success responses.
- Every API-backed UI must implement `Loading`, `Success`, `Empty` (with CTA), and `Error` (normalized Vietnamese message + `Thử lại`).

## 4. Reference & Verification

- Service contracts & ADR exceptions: [references/service-contracts.md](./references/service-contracts.md)
- Verify after edits:
  ```bash
  npm test
  npm run lint
  npm run test:api:dry
  ```
