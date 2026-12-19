# Monorepo Workspace & Port Map

| Workspace | Package | Dev/Preview Port | Shell Route | Production Env Override |
| :--- | :--- | :--- | :--- | :--- |
| `apps/shell` | `@taca/shell` | `5173` (Host) | `/` | `VITE_ENABLE_DEV_NAV=false` |
| `apps/buyer` | `@taca/buyer` | `5174` (Remote) | `/*` | `VITE_REMOTE_BUYER_URL` |
| `apps/seller` | `@taca/seller` | `5175` (Remote) | `/seller/*` | `VITE_REMOTE_SELLER_URL` |
| `apps/admin` | `@taca/admin` | `5176` (Remote) | `/admin/*` | `VITE_REMOTE_ADMIN_URL` |
| `apps/landing` | `@taca/landing` | `5177` (Standalone) | Standalone / `/landing/` | `VITE_STORE_URL`, `VITE_BASE` |
| `shared/ui-components` | `@taca/ui-components` | Workspace Package | Shared | — |
| `shared/utils` | Shared Utils | Direct Import | Shared (Web + Mobile) | `VITE_API_URL`, `VITE_API_TIMEOUT` |
| `mobile` | `@taca/mobile` | Expo (`8081` Metro) | Native / Expo Web | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_USE_MOCK` |

## Gateway Proxy Rule

- Local Vite proxy (`VITE_GATEWAY_TARGET`) defaults to `http://localhost:8090` (API Gateway).
- Port `8081` is `user-auth-service` directly and must **never** be set as `VITE_GATEWAY_TARGET`.
