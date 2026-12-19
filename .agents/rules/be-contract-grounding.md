---
description: Activate when integrating, auditing, or modifying API calls, DTO payloads, order/payment/KYC state machines, or error handling against Taca Backend microservices.
trigger: model_decision
---

# Backend Contract Grounding Rules

1. **Strict DTO Payloads**: Send only whitelisted fields accepted by BE validators (`forbidNonWhitelisted` / Bean Validation). Never attach extra UI-only fields (e.g., `pickupSlot` on `PATCH /seller/orders/{id}/fulfill`, extra keys on `/checkout/preview`, `/checkout`, or `POST /products/{id}/reviews`).
2. **State Machines & Permissions**:
   - `OrderStatus` (7): `PENDING_INVENTORY`, `PENDING_PAYMENT`, `CONFIRMED`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED` + HTTP `202 PENDING_RECONCILIATION`.
   - Seller fulfillment is strictly 2-step: `CONFIRMED` -> `ACCEPT` -> `PROCESSING` -> `SHIP` -> `SHIPPED`.
   - Buyer cancellation is allowed before `SHIPPED` (`PENDING_INVENTORY`, `PENDING_PAYMENT`, `CONFIRMED`, `PROCESSING`).
   - Seller Payout (`ADR-003`): Manual `POST /seller/payouts` returns `404` in Live mode — display automatic `T+2` settlement notice instead of faking success.
   - Review Media: `rating-comment-service` `MediaService` currently throws `501 NotImplementedException` — do not expose dead upload UI until BE implements it.
3. **Idempotency & Optimistic Locking**:
   - Preserve the same `Idempotency-Key` across network/5xx/`409 CHECKOUT_IN_PROGRESS` retries; rotate only when payload changes or non-retryable 4xx occurs.
   - Always pass `version` on mutable entities (SPU/SKU, Inventory, Order Fulfill/Cancel) and refresh state cleanly on `409 *_VERSION_CONFLICT`.
4. **Live Error Hygiene**: Map BE error codes via `shared/utils/error-normalizer.js` and `error-registry.js` to safe, user-friendly Vietnamese copy.
