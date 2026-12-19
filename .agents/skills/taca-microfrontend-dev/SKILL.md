---
name: taca-microfrontend-dev
description: >-
  Use when developing features, editing shared UI primitives (@taca/ui-components),
  updating Module Federation host/remote configs, or running lint/test/build
  across the Taca Ecommerce Web Monorepo (Shell 5173, Buyer 5174, Seller 5175,
  Admin 5176, Landing 5177).
---

# Taca Micro-Frontend Development Skill

## 1. Architecture & Isolation Rules

- **Zero Business Logic in Shell (`@taca/shell`)**: Shell handles only container layout, top-level routing, and lazy remote loading wrapped in `<Suspense>` + `<RemoteErrorBoundary>`.
- **Shared Primitives (`@taca/ui-components`)**: Keep components zero-logic, styled with Tailwind CSS v3 + preset tokens, 100% `lucide-react` icons, and complete `PropTypes`.
- **Modal A11y Baseline**: Every modal must support `Escape` to close (when not submitting), `role="dialog"`, `aria-modal="true"`, accessible close label, and `document.body.style.overflow = 'hidden'` cleanup.
- **Multi-Category UI**: Never hardcode electronics-only presets or static category lists; consume live `GET /categories` and support all retail verticals.

## 2. Local & Production Build Order

1. Edit feature or shared package (`apps/*` or `shared/*`).
2. Keep remote URLs configurable via `VITE_REMOTE_*_URL` and base paths via `VITE_BASE` (see [references/workspace-map.md](./references/workspace-map.md)).
3. On Windows, run `npm test` with canonical uppercase drive path (`D:/di_hoc/taca_ecommerce`) to prevent duplicate Node ESM React instances.

## 3. Definition of Done (Verification Loop)

Run all 4 commands after the final edit:

```bash
npm run lint
npm test
npm run build:remotes
npm run build -w @taca/shell
```
