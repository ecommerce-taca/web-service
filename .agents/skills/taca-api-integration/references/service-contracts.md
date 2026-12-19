# Taca 12-Microservice Contracts & Exceptions

| # | Service | Gateway Prefix | Key Contracts & Notes |
| :--- | :--- | :--- | :--- |
| 01 | `user-auth-service` | `/api/v1/auth/*`, `/api/v1/users/*`, `/api/v1/addresses/*` | Phone stored as E.164 (`+84`), displayed as `0...` (`formatPhoneDisplay`). `PUT /users/me` accepts only `{ full_name, phone, date_of_birth }`. |
| 02 | `admin-kyc` | `/api/v1/admin/kyc/*`, `/api/v1/seller/kyc/*` | Queue supports tabs `PENDING`, `NEEDS_INFO`, `APPROVED`, `REJECTED`. Review requires Step-Up MFA for all decisions. |
| 03 | `Product-Catalog-Service` | `/api/v1/products/*`, `/api/v1/categories/*`, `/api/v1/seller/products/*` | Uses `attributes` (not `attribute_definitions`) and `rating_summary.avg`. Update mutations return new `version`. |
| 04 | `inventory-services` | `/api/v1/seller/inventory/*`, `/api/v1/admin/inventory/*` | `GET /seller/inventory` supports `{ page, size, status, product_id }`. Adjustments require `Idempotency-Key` + `version`. |
| 05 | `search-service` | `/api/v1/products/search`, `/api/v1/products/suggest` | Supports `facets.attributes` and `attribute[k]` query filters; use for `brand` and `rating_desc` sorting. |
| 06 | `voucher-service` | `/api/v1/vouchers/*`, `/api/v1/seller/vouchers/*`, `/api/v1/admin/vouchers/*` | 3-slot stacking: max 1 `PLATFORM` + 1 `FREESHIP` + 1 `SHOP` per `shop_id`. `GET /vouchers/validate` may return `candidates[]` on `AMBIGUOUS_CODE`. |
| 07 | `cart-service` & `order-service` | `/api/v1/cart/*`, `/api/v1/checkout/*`, `/api/v1/orders/*`, `/api/v1/seller/orders/*` | Strict checkout DTO (`cart_id`, `selected_item_ids`, `address_id`, `payment_method`, `voucher_ids`). `SHIP` may return HTTP `202 PENDING_RECONCILIATION`. |
| 08 | `payment-wallet-service` | `/api/v1/payments/*`, `/api/v1/seller/wallet/*`, `/api/v1/admin/finance/*` | **ADR-003**: Manual `POST /seller/payouts` returns `404` (payouts settle automatically `T+2`). VNPAY status verified via `GET /payments/{paymentId}`. |
| 09 | `shipment-service` | `/api/v1/orders/{id}/shipment` | Returns `timeline[]` ascending; sort descending by `occurred_at` in UI. `404` before shipment creation is normal. |
| 10 | `rating-comment-service` | `/api/v1/products/{id}/reviews`, `/api/v1/reviews/*` | Only `DELIVERED` orders can be reviewed (`409 REVIEW_ALREADY_EXISTS`). Media upload endpoints currently return `501 NotImplementedException`. |
| 11 | `message-service` | `/api/v1/conversations/*`, `/ws/messages` | Gateway exposes `/ws/messages` for realtime chat. Do not ship disabled "Coming soon" buttons or fake chat toasts. |
| 12 | `notification-service` | `/api/v1/notifications/*`, `/api/v1/admin/notifications/deliveries` | Full 7 endpoints: list, unread-count, mark-read, read-all, get/put preferences (`locked` items disabled), admin deliveries. |
