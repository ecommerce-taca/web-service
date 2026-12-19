---
description: Core architectural invariants for Taca Ecommerce Web and Mobile. Always active.
trigger: always_on
---

# Taca Core Invariants

1. **API Gateway Only**: Every FE/Mobile HTTP call goes through `/api/v1` (local Gateway proxy port `8090`; never call internal microservice ports such as `8081`). WebSocket chat uses `/ws/messages`.
2. **Zero Mock Leakage in Live Mode**: When `VITE_USE_MOCK=false` or `EXPO_PUBLIC_USE_MOCK=false`, never fall back to mock arrays, never fabricate success responses on `404`/`501`, and never write live state into `localStorage` mock caches.
3. **Never Invent BE Contracts**: Verify endpoints, DTO fields, enums, and status codes against real BE repos (`ecommerce-taca/*`) or `ecommerce-taca/docs` before coding. If uncertain or BE lacks an endpoint, ask the user instead of inventing UI/API.
4. **4 Mandatory UI States**: Every API-driven view/modal must handle `Loading`, `Success`, `Empty` (with CTA), and `Error` (safe Vietnamese message + Retry button). Never leak raw Axios errors, stack traces, tokens, OTPs, or PII to UI or `console`.
5. **Icon & Shared Standards**: Use 100% `lucide-react` (Web) / `lucide-react-native` (Mobile) — zero text emoji icons. All `@taca/ui-components` primitives require `PropTypes`.
6. **Verification Before Completion**: Never claim work is done until running and passing the relevant checks (`npm test`, `npm run lint`, `npm run lint:mobile`, `npm run test:api:dry`, `npm run build:remotes`, `npm run build -w @taca/shell`).
