# Taca Mobile App (Buyer) — Engineering Rules

## 1. VAI TRÒ & KIẾN TRÚC CÔ LẬP

`mobile/` là ứng dụng di động **Buyer Storefront** (Android & iOS) xây dựng trên **React Native + Expo (Managed Workflow) + Expo Router + NativeWind v4**.

- **Cô lập dependency:** `mobile/` nằm ngoài `workspaces` của root `package.json` và giữ `mobile/node_modules` độc lập (React 19 / RN 0.88), tránh mọi xung đột với hệ thống Web Micro-Frontend (React 18 / Vite).
- **Chia sẻ code trực tiếp từ `shared/`:** `mobile/metro.config.js` cấu hình `watchFolders: ['../shared']` cùng `disableHierarchicalLookup: true` để import trực tiếp:
  - `shared/utils/create-api-client.js` (lõi Axios + 401 refresh queue)
  - `shared/utils/error-normalizer.js` & `shared/utils/error-registry.js`
  - `shared/utils/adapters/product.adapter.js`, `phone.js`, `location.js`, `shipment.js`, `vietnam-address.json`
  - `shared/ui-components/tailwind-preset.js` (Design Tokens đồng bộ với Penpot & Web)

---

## 2. QUY TẮC BẮT BUỘC

1. **Không gọi `apiClient` trực tiếp trong màn hình/component:** Luôn đi qua tầng Feature API Service (`src/features/<domain>/services/*.api.js`) + `@tanstack/react-query`.
2. **Bảo mật Token & Môi trường:**
   - Lưu `access_token` & `refresh_token` qua `tokenStorage` (`expo-secure-store`), tuyệt đối không dùng `AsyncStorage` cho token hay log mật khẩu/token ra console.
   - URL API Gateway đọc từ `EXPO_PUBLIC_API_URL` trong `mobile/.env` (không commit `.env`).
3. **UI/UX & Design Tokens:**
   - 100% icon dùng `lucide-react-native`, không dùng text emoji giả lập icon.
   - Mọi màn hình gọi API phải xử lý đủ 4 trạng thái: `Loading`, `Success`, `Empty`, `Error` (dùng `LoadingState`, `EmptyState`, `ErrorState` từ `src/components/ui`).
4. **Thanh toán VNPAY:** Tuyệt đối không giả lập xác nhận thành công trên client; luôn xác nhận trạng thái giao dịch qua `GET /payments/{paymentId}`.

---

## 3. LỆNH PHÁT TRIỂN & KIỂM TRA

```bash
cd mobile
cp .env.example .env
npm start          # Khởi động Expo dev server
npm run lint       # Kiểm tra ESLint (eslint-config-expo)
```
