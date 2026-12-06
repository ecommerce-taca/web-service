# 07 — Báo cáo kiểm thử & xác minh UI/UX (QA & Verification Report)

## 1. Kết quả kiểm tra tự động sau lần chỉnh sửa cuối cùng

| Hạng mục kiểm tra | Lệnh thực thi | Kết quả | Chi tiết quan sát thực tế |
| :--- | :--- | :--- | :--- |
| **Unit Tests** (`inventory` & `seller-refinement`) | `node --test --test-force-exit --test-reporter=spec tests/inventory.unit.test.mjs tests/seller-refinement.unit.test.mjs` | **PASS (14/14)** | 14 test cases pass, 0 fail, chạy sau bản sửa cuối |
| **Workspace ESLint** | `npm run lint` | **PASS (exit 0)** | Toàn bộ `@taca/admin`, `@taca/buyer`, `@taca/landing`, `@taca/seller`, `@taca/shell` đạt 0 errors, 0 warnings |
| **Production Build Remotes & Shell** | `npm run build:remotes && npm run build -w @taca/shell` | **PASS (exit 0)** | Build thành công `@taca/buyer`, `@taca/seller`, `@taca/admin` và `@taca/shell` |
| **Static JSX Hygiene Scan** | `batch_search` trên `apps/seller/src/**/*.jsx` | **PASS** | Không còn `window.confirm`, `window.alert`, `alert()`, `X-MFA-Step-Up`, `ADR-003`, `shadow-2xs`, `backdrop-blur-xs`, `⏳`/`🎉`/`⚠️`/`⌕`/`＋`/`▴`/`▾` trong UI JSX |

## 2. Phạm vi Unit Test mới (`tests/seller-refinement.unit.test.mjs`)
1. `sellerProductApi.getProducts` truyền đúng tham số `sort` BE (`title:asc`, bỏ qua default `updated_at:desc`) ở Live mode.
2. `getSellerOrders` chuẩn hóa đúng envelope lồng `{ data: { items, meta } }` ở Live mode.
3. `bulkAcceptSellerOrders` và `cancelSellerOrder` gắn đúng `Idempotency-Key` và body chuẩn.
4. `createSellerVoucher` & `getSellerVouchers` ở Mock mode ghi nhận đúng `usageLimit` tùy biến và loại `SHIPPING`.
5. `sellerFinanceApi.getRevenue` truyền đủ `{ from, to, granularity }` và `requestPayout` xử lý 404 policy T+2.
6. `VIETNAM_BANK_CATALOG` có từ 10 ngân hàng trở lên bao gồm `NCB` và `VCB`.

## 3. Các mục NOT TESTED (chưa chạy được do môi trường)
- **Live End-to-End Browser Flow với Backend Docker/Microservices:** Không có các container microservices BE chạy cục bộ trong phiên này, nên toàn bộ tương tác UI thực tế qua mạng tới API Gateway (`auth`, `catalog`, `inventory`, `order`, `payment`, `shipment`) mang trạng thái **NOT TESTED** ở runtime E2E và cần được kiểm thử lại khi triển khai môi trường Staging/Local BE.
