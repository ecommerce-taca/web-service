---
name: taca-preprod-audit
description: >-
  Use when performing a comprehensive Pre-Production QA/Architecture Audit comparing
  Taca Web & Mobile FE against live Backend repos (ecommerce-taca/*) and docs
  (ecommerce-taca/docs), classifying P0/P1/P2 findings, and producing a Go/No-Go report.
---

# Taca Pre-Production Audit Skill

## 1. Parallel Subagent Strategy (Orchestrator-Worker)

Decompose full-system audits into **5 parallel read-only subagents** to prevent context dilution:

1. **Auth, User, KYC & Admin Portal** (`user-auth-service`, `apps/admin`, `apps/buyer/auth`)
2. **Catalog, Search, Inventory, Rating, Chat & Notification** (`Product-Catalog-Service`, `search-service`, `inventory-services`, `rating-comment-service`, `message-service`, `notification-service`)
3. **Cart, Checkout, Voucher, Payment, Order, Shipment & Invoice** (`cart-service`, `order-service`, `payment-wallet-service`, `shipment-service`, Web + Mobile)
4. **UI/UX, Responsive (375/768/1440px), 4 States & A11y** (Buyer, Seller, Admin, Landing, Mobile)
5. **Production Readiness, Build, Env & Security** (Module Federation, Gateway `/api/v1` & `/ws/messages`, Expo EAS, `.env.example`)

## 2. Evidence & Classification Rules

- Every finding must cite `file:line`, FE symbol, BE controller/DTO or doc evidence, reproduction steps, and concrete fix.
- Classify strictly as `P0` (release blocker), `P1` (contract mismatch / security / missing core flow), or `P2` (UX polish / responsive / hygiene). See [references/audit-rubric.md](./references/audit-rubric.md).
- Do not edit code during audit-only turns until the user approves the remediation plan.

## 3. Mandatory Verification Commands

```bash
npm test
npm run lint
npm run lint:mobile
npm run test:api:dry
npm run build:remotes
npm run build -w @taca/shell
```
