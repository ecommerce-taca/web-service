# Pre-Production Audit Rubric & Go/No-Go Gate

## Severity Levels

- **P0 — Production Blocker**: Broken core flow, wrong money/VAT calculation, authorization bypass, live mock data leakage, secret/token exposure, or build failure.
- **P1 — Contract & Operational Gap**: DTO mismatch (`400`/`404`/`409`), missing state machine transition, race condition, missing timeout/retry, or unguarded RBAC call.
- **P2 — UI/UX Polish & Hygiene**: Raw enum/code text in consumer copy, missing modal scroll lock or `aria-pressed`, minor `375px` crowding, missing optional `.env.example` keys or test script coverage.

## Go-Live Gate

- `P0 === 0` (mandatory)
- All 6 verification commands (`npm test`, `npm run lint`, `npm run lint:mobile`, `npm run test:api:dry`, `npm run build:remotes`, `npm run build -w @taca/shell`) exit `0`.
- Live smoke test against API Gateway (`8090` / Staging URL) confirms Auth, Catalog, Cart, Checkout, VNPAY, Order Fulfill, and Notifications.
