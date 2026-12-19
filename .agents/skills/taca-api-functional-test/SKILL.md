---
name: taca-api-functional-test
description: >-
  Use when running npm run test:api or npm run test:api:dry, seeding multi-category
  catalog data (scripts/data/*), or adding/maintaining functional tests across all
  12 Taca Backend microservices in scripts/services/.
---

# Taca API Functional Test & Seed Skill

## 1. Commands

```bash
# Dry-run all 12 services without a live backend (CI / local pre-commit check)
npm run test:api:dry

# Live functional test against API Gateway (default http://localhost:8090/api/v1)
npm run test:api

# Seed 7 categories and 15 multi-category products
npm run seed:products

# Run specific services only
node scripts/run-all.mjs --only=01,07,12
```

## 2. Maintenance Rules

- `--dry-run` must **never** write fake tokens or mutate `scripts/.state.json`.
- Whenever a new endpoint or service is added in `apps/*/src/**/services/*.api.js` or `shared/utils/*.api.js`, add matching coverage in `scripts/services/` and register it in `scripts/run-all.mjs`.
- Gateway default target is `http://localhost:8090/api/v1` (never `8081`).
- Service matrix & details: [references/service-matrix.md](./references/service-matrix.md) and [scripts/README.md](../../../scripts/README.md).

## 3. Verification

```bash
npm run test:api:dry
```
Confirm `0 failed` across all 12 service modules (`01-auth-user` through `12-notification`).
