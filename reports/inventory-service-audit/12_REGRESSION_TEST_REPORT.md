# 12 — Báo cáo kiểm thử hồi quy & chất lượng mã nguồn (Regression & Build Verification Report)

---

## 1. Kết quả kiểm thử tự động (`tests/inventory.unit.test.mjs`)

- **Công cụ:** `node --test --test-reporter=spec tests/inventory.unit.test.mjs` (Node.js `v24.13.0`).
- **Tổng số test cases:** **8 / 8 PASSED** (0 fail, 0 skip).

| STT | Tên Test Case | Phạm vi kiểm chứng | Kết quả |
|---:|---|---|---|
| 1 | `buildSellerInventoryQuery whitelists only BE-supported params and drops unsupported ones` | Whitelist `page`, `size`, `sku_id`, `product_id`, `status`; loại `search`, `low_stock`, `shop_id` | ✅ PASS |
| 2 | `buildSellerInventoryQuery rejects invalid UUIDs and clamps page/size` | Chặn UUID sai định dạng (`INVENTORY_INVALID_INPUT`), clamp `page >= 1`, `size <= 100`, bỏ status lạ | ✅ PASS |
| 3 | `getSellerInventory (LIVE mode) preserves { data, meta } after apiClient unwraps response.data` | Xác nhận fix P0 bug: `res.data` là array items và `res.meta` giữ nguyên `request_id`, `page`, `size`, `total`, `total_pages` | ✅ PASS |
| 4 | `adjustSellerInventory (LIVE mode) sends PATCH + Idempotency-Key + exact DTO` | Kiểm tra HTTP `PATCH /seller/inventory/{skuId}/adjust`, header `Idempotency-Key`, body `{ delta_available, reason, version }` | ✅ PASS |
| 5 | `adjustSellerInventory validates client input constraints (delta!=0, reason<=255, version>=1)` | Kiểm tra `delta_available == 0`, `reason` rỗng/dài > 255, `version < 1` bị chặn với `INVENTORY_ADJUSTMENT_INVALID` | ✅ PASS |
| 6 | `adjustSellerInventory (MOCK mode) enforces optimistic lock, status ACTIVE, set to 0, overflow, and idempotency` | Kiểm tra set tồn kho về `0`, replay cùng `Idempotency-Key`, xung đột `INVENTORY_IDEMPOTENCY_CONFLICT`, `INVENTORY_CONCURRENCY_CONFLICT`, `INVENTORY_STOCK_INSUFFICIENT`, overflow `> 999999999` (`400 INVENTORY_ADJUSTMENT_INVALID`), `INVENTORY_SKU_DISABLED` | ✅ PASS |
| 7 | `normalizeInventoryError maps all BE ErrorCodes accurately` | Kiểm tra map envelope `{ error: { code, message, trace_id } }` và flag `isConcurrencyConflict` | ✅ PASS |
| 8 | `Admin reconciliation query builder & live API contract (GET /admin/inventory/reconciliation + X-MFA-Step-Up)` | Kiểm tra bắt buộc `stepUpToken`, validate `from <= to`, gửi header `X-MFA-Step-Up`, query params chuẩn, map `requiresMfa` khi `403` | ✅ PASS |

---

## 2. Kết quả Lint & Production Build

| Kiểm tra | Lệnh thực thi | Phạm vi | Kết quả |
|---|---|---|---|
| **ESLint** | `npm run lint` | `@taca/admin`, `@taca/buyer`, `@taca/landing`, `@taca/seller`, `@taca/shell` | ✅ PASS (0 errors, 0 warnings) |
| **Build Remotes** | `npm run build:remotes` | `@taca/buyer`, `@taca/seller`, `@taca/admin` (Vite + Module Federation) | ✅ PASS |
| **Build Shell Host** | `npm run build -w @taca/shell` | `@taca/shell` (Vite + Module Federation) | ✅ PASS |

> **Ghi chú:** Các module `Orders`, `Shipment`, `Payment`, `Rating & Comment`, `Admin Finance`, `Admin KYC`, `Admin Catalog` không bị thay đổi ngoài phạm vi và đều pass lint + production build.
