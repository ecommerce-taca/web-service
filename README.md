# Taca E-commerce Frontend Monorepo

Hệ thống giao diện **Web (Micro-Frontend)** và **Mobile (React Native / Expo)** cho sàn thương mại điện tử **Taca E-commerce**.

## Công nghệ chính

- **Web Core**: React 18, JavaScript (ES Modules), Vite 5, Tailwind CSS v3, `lucide-react`
- **Micro-Frontend**: `@originjs/vite-plugin-federation` (npm workspaces: `apps/*`, `shared/*`)
- **Mobile (`mobile/`)**: React Native, Expo Router, NativeWind v4 (dùng chung Design Tokens và pure utils với Web)
- **Networking**: Axios (qua Shared API Client với auto-refresh token, cross-tab sync, `Idempotency-Key` và error normalizer)
- **Testing & Quality**: Node.js built-in test runner (`node --test`), ESLint 9, Husky, `lint-staged`, Commitlint (Conventional Commits)

---

## Kiến trúc hệ thống

```text
Browser (Host: Shell - Port 5173)             Mobile App (Expo - mobile/)
  ├── Remote: Buyer  (Port 5174) ─ Route: /*           │
  ├── Remote: Seller (Port 5175) ─ Route: /seller/*    │
  └── Remote: Admin  (Port 5176) ─ Route: /admin/*     │
         │                                             │
         ▼                                             ▼
  Shared UI (@taca/ui-components) & Shared Utils (shared/utils)
         │
         ▼
  API Gateway / Local Proxy (:8090 — /api/v1, /ws) ──► Backend Microservices
```

> Mọi request từ Frontend đều đi qua **API Gateway** theo prefix `/api/v1` (và `/ws` cho realtime), không gọi trực tiếp tới từng port microservice nội bộ (ví dụ `user-auth-service` chạy riêng ở cổng `8081`).

---

## Cấu trúc thư mục

| Đường dẫn | Vai trò | Cổng (Dev) |
| :--- | :--- | :---: |
| `apps/shell` | Ứng dụng Host (Module Federation container, global routing, crash boundary) | `5173` |
| `apps/buyer` | Storefront người mua (tìm kiếm, danh mục, chi tiết sản phẩm, giỏ hàng, thanh toán VNPAY/COD, đơn hàng, đánh giá, hồ sơ) | `5174` |
| `apps/seller` | Kênh người bán (onboarding 4 bước, quản lý sản phẩm & biến thể SKU, tồn kho, đơn hàng, tài chính/đối soát, thông báo) | `5175` |
| `apps/admin` | Cổng quản trị hệ thống (RBAC, 2FA & Step-Up MFA, duyệt KYC, quản lý sản phẩm/danh mục/VAT, tồn kho, voucher sàn, tài chính, chỉ mục tìm kiếm, thông báo, nhật ký kiểm toán) | `5176` |
| `apps/landing` | Trang giới thiệu nền tảng Taca (ứng dụng độc lập) | `5177` |
| `mobile/` | Ứng dụng di động cho người mua (Expo / React Native — xem [`mobile/README.md`](./mobile/README.md)) | Expo |
| `shared/ui-components` | Thư viện UI Design System dùng chung (`@taca/ui-components`) & Tailwind preset | — |
| `shared/utils` | API Client, chuẩn hóa lỗi, product adapter, notification API/hook, bảo mật & địa chỉ Việt Nam | — |
| `tests/` | Unit tests cho Web adapters, API client, error handling, dialogs và Mobile catalog/auth | — |
| `scripts/` | Bộ script kiểm thử chức năng API Gateway & seed dữ liệu sản phẩm/danh mục | — |
| `deploy/nginx/` | Cấu hình Nginx cho production container | — |
| `docs/` | Tài liệu kiến trúc, API contracts, design system và báo cáo kiểm toán | — |

---

## Chạy Web ở môi trường Local (Development)

### Yêu cầu
- **Node.js 20+** và **npm 10+**

### Các bước khởi chạy

1. **Cài đặt dependencies** (tại thư mục gốc monorepo):
   ```bash
   npm install
   ```

2. **Tạo file biến môi trường**:
   ```bash
   cp .env.example .env
   ```

3. **Khởi chạy toàn bộ hệ thống Web (Shell + 3 Remotes)**:
   ```bash
   npm run dev
   ```
   Lệnh này sẽ lần lượt build 3 remote (`buyer`, `seller`, `admin`), chạy preview server cho các remote và khởi chạy dev server cho `shell`.

4. **Truy cập ứng dụng**:
   - **Trang người mua (Buyer)**: `http://localhost:5173`
   - **Kênh người bán (Seller)**: `http://localhost:5173/seller`
   - **Trang quản trị (Admin)**: `http://localhost:5173/admin`
   - **Landing page (chạy riêng)**: `npm run dev:landing` → `http://localhost:5177`

> Để chạy ứng dụng di động `mobile/`, xem hướng dẫn chi tiết tại [`mobile/README.md`](./mobile/README.md).

---

## Biến môi trường (`.env.example`)

| Biến | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `VITE_API_URL` | `/api/v1` | Prefix đường dẫn API gửi lên API Gateway |
| `VITE_USE_MOCK` | `false` | Bật/tắt chế độ mock nội bộ khi phát triển FE độc lập (`true` chỉ có hiệu lực ở môi trường dev, tự động tắt ở production build) |
| `VITE_GATEWAY_TARGET` | `http://localhost:8090` | Địa chỉ API Gateway / Local Proxy dùng cho Vite dev proxy (`/api` và `/ws`) |
| `VITE_WS_URL` | *(tùy chọn)* | URL WebSocket thông báo realtime (mặc định suy ra từ `VITE_GATEWAY_TARGET`) |
| `VITE_REMOTE_BUYER_URL` | `http://localhost:5174/assets/remoteEntry.js` | URL `remoteEntry.js` của remote Buyer |
| `VITE_REMOTE_SELLER_URL` | `http://localhost:5175/assets/remoteEntry.js` | URL `remoteEntry.js` của remote Seller |
| `VITE_REMOTE_ADMIN_URL` | `http://localhost:5176/assets/remoteEntry.js` | URL `remoteEntry.js` của remote Admin |
| `VITE_GOOGLE_CLIENT_ID` | *(public client id)* | Google OAuth 2.0 Web Client ID cho đăng nhập Google |

---

## Các lệnh thường dùng

| Lệnh | Mục đích |
| :--- | :--- |
| `npm run dev` | Build remotes, chạy preview remotes và dev server cho Shell |
| `npm run dev:shell` | Chỉ chạy dev server cho `@taca/shell` (port `5173`) |
| `npm run dev:landing` | Chỉ chạy dev server cho `@taca/landing` (port `5177`) |
| `npm run build:remotes` | Build production cho 3 remote (`buyer`, `seller`, `admin`) |
| `npm run build -w @taca/shell` | Build production cho `@taca/shell` |
| `npm run serve:remotes` | Chạy preview server cho 3 remote sau khi build |
| `npm run lint` | Chạy ESLint kiểm tra toàn bộ workspaces |
| `npm test` | Chạy toàn bộ unit tests (`tests/*.test.mjs`) |
| `npm run test:api:dry` | Kiểm tra cấu trúc bộ script API functional test (không gọi mạng) |
| `npm run test:api` | Chạy kiểm thử chức năng qua API Gateway thực tế |
| `npm run seed:products` | Seed dữ liệu danh mục và sản phẩm mẫu qua API Gateway |

---

## Build & Deploy Web bằng Docker

`Dockerfile` sử dụng multi-stage build:
1. **Stage `build` (`node:22-alpine`)**: Build tĩnh `buyer`, `seller`, `admin`, `landing` và `shell` dùng đường dẫn tương đối cùng origin (`/api/v1`, `/remotes/<app>/assets/remoteEntry.js`).
2. **Stage `runtime` (`nginxinc/nginx-unprivileged:1.27-alpine`)**: Phục vụ file tĩnh qua Nginx không chạy bằng root tại cổng **`8080`**, kèm endpoint healthcheck `/healthz` (cấu hình tại `deploy/nginx/default.conf`).

### Chạy local bằng Docker Compose

Từ thư mục `web-service`, chạy `docker compose up --build -d`. Truy cập `http://localhost:8080`, `/seller`, `/admin` hoặc `/landing/`. Kiểm tra trạng thái bằng `docker compose ps` và `docker compose logs -f`. Dừng bằng `docker compose down`.

Proxy local chuyển `/api/` và `/ws/` tới `http://host.docker.internal:8090` mặc định. API Gateway cần chạy và có thể truy cập từ container. Để đổi địa chỉ, cổng web hoặc Google Client ID, tạo `.env` tại thư mục `web-service` với các biến sau rồi build lại khi đổi Client ID.

```dotenv
GATEWAY_URL=http://host.docker.internal:8090
WEB_PORT=8080
VITE_GOOGLE_CLIENT_ID=
```

`GATEWAY_URL` chỉ gồm scheme, host và port, không thêm đường dẫn hoặc dấu `/` cuối. Nếu Gateway nằm trong mạng Docker khác, dùng địa chỉ có thể truy cập từ container proxy. Healthcheck của web tại `/healthz` chỉ kiểm tra frontend.

### Build image độc lập
```bash
docker build \
  --build-arg VITE_GOOGLE_CLIENT_ID="<your-google-client-id>" \
  -t taca-web-frontend .
```

### Chạy container
```bash
docker run -d \
  -p 8080:8080 \
  --name taca-web \
  taca-web-frontend
```

Kiểm tra nhanh container:
- Ứng dụng: `http://localhost:8080`
- Healthcheck: `http://localhost:8080/healthz` → `ok`

> Trong môi trường staging/production, container này được đặt sau API Gateway (Kong) hoặc reverse proxy định tuyến `/api/v1` và `/ws` về backend microservices.

---

## Quy ước phát triển & Tài liệu tham khảo

- **Git Hooks**: Dự án cấu hình Husky + `lint-staged` (tự động `eslint --fix` trên file `.js/.jsx`) và `commitlint` yêu cầu commit theo chuẩn **Conventional Commits** (`feat(...)`, `fix(...)`, `refactor(...)`, `chore(...)`, `docs(...)`).
- **Quy tắc kỹ thuật toàn cục**: [`AGENTS.md`](./AGENTS.md)
- **Hướng dẫn Mobile App**: [`mobile/README.md`](./mobile/README.md) & [`mobile/AGENTS.md`](./mobile/AGENTS.md)
- **Tài liệu kỹ thuật & API**: [`docs/README.md`](./docs/README.md)
- **Hướng dẫn script test API & seed dữ liệu**: [`scripts/README.md`](./scripts/README.md)
