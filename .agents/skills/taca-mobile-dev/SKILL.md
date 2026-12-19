---
name: taca-mobile-dev
description: >-
  Use when developing, debugging, or polishing the Taca Buyer Mobile app
  (mobile/, React Native + Expo Router + NativeWind v4), syncing shared/
  utilities, handling SecureStore auth, VNPAY checkout/order flows, or fixing
  Mobile UI/UX and accessibility issues.
---

# Taca Mobile Development Skill

## 1. Architecture & Isolation

- `mobile/` keeps its own isolated `node_modules` (outside root npm workspaces) and imports pure JS utilities directly from `../shared/utils/*` (`create-api-client.js`, `phone.js`, `shipment.js`, `error-normalizer.js`, `adapters/*`).
- Route all API calls through `mobile/src/features/<domain>/services/*.api.js` + `@tanstack/react-query` hooks (`useMobile*.js`).
- Store JWT tokens exclusively in `expo-secure-store` (`tokenStorage`), never `AsyncStorage`. Never enable global `usesCleartextTraffic: true` in `mobile/app.json`.

## 2. Mobile UX & Vietnamese User Standards

- **Phone Display vs Payload**: Always display Vietnamese phone numbers with leading `0` via `formatPhoneDisplay()`, while normalizing to `+84` via `toBackendPhone()` on submission.
- **Friendly Inputs**: Never force users to type ISO dates (`YYYY-MM-DD`); use `DateOfBirthPickerModal` (3-column Ngày/Tháng/Năm + decade jump) showing `DD/MM/YYYY` and submitting `YYYY-MM-DD`.
- **Clean Consumer Copy**: Avoid raw internal codes (`#ORD-...`, `PENDING_RECONCILIATION`, `ORDER_VERSION_CONFLICT`) in primary headings; lead with clear Vietnamese status copy.
- **Accessibility & 4 States**: Use 100% `lucide-react-native` icons, provide `accessibilityRole="button"` + `accessibilityLabel="Đóng"` on modal close buttons, and render `LoadingState`, `EmptyState`, `ErrorState` (with Retry) for every query/mutation.
- Detailed checklist: [references/mobile-ux-checklist.md](./references/mobile-ux-checklist.md)

## 3. Verification Loop

```bash
npm run lint:mobile
npm test
```
