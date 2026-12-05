# 06 — KẾ HOẠCH CHỈNH SỬA FRONTEND (IMPLEMENTATION PLAN)

## Thứ tự thực hiện theo Phase & Dependency

### Phase 5.1 — Chuẩn hóa Shared/Buyer Shipment Helper & `shipment.api.js` (P0)
- **Tạo helper map `ShipmentStatus` & `Carrier` (`shared/utils/shipment.js` hoặc dùng chung cho Buyer & Seller):**
  - Map chính xác 7 trạng thái `ShipmentStatus.java`: `CREATED`, `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `FAILED`, `CANCELLED`, `PENDING_RECONCILIATION`.
  - Map chính xác 4 `Carrier.java`: `GHN`, `SPX`, `J&T`, `MOCK`.
  - Helper `extractShipmentErrorMessage(err)` đọc `{ error: { code, message, details, trace_id } }`.
- **Sửa `apps/buyer/src/features/account/services/shipment.api.js`:**
  - Khi `404 SHIPMENT_NOT_FOUND`: trả `createResponseEnvelope(null)` (hoặc `OrderDetailPage` kiểm tra `shipment && !shipment.notCreated`), đảm bảo `OrderDetailPage` rơi đúng vào nhánh `"Người bán đang chuẩn bị hàng"`.
  - Hỗ trợ `AbortSignal` (`options.signal`).
  - Xóa `carrier_name` giả khỏi mock fallback để khớp 100% `ShipmentCommandService.view()`.

### Phase 5.2 — Hoàn thiện Buyer Tracking UI (`OrderDetailPage.jsx`) (P0/P1/P2)
- Kiểm tra `shipment && !shipment.notCreated` đúng cách.
- Bắt lỗi non-404 (`403`/`500`) từ `shipmentApi.getOrderShipment`, hiển thị trạng thái lỗi + nút `Thử lại`.
- Hiển thị badge trạng thái `ShipmentStatus` bằng tiếng Việt, tên hãng vận chuyển map từ `shipment.carrier`, `tracking_code`, `estimated_delivery`, `checkout_shipping_fee` (nếu có), và `timeline` (`status`, `occurred_at`, `source`, `note`).
- Gỡ bỏ ngày giờ hardcode giả (`'27/08 10:30'`, ...) ở `timelineSteps` của `OrderDetailPage.jsx`.

### Phase 5.3 — Tích hợp Seller Tracking (`seller-order.api.js` + `OrderDetailModal.jsx` + `PrepareShipmentModal.jsx`) (P1/P2)
- Thêm `getSellerOrderShipment(orderId, { signal })` gọi `GET /seller/orders/${orderId}/shipment` trong `apps/seller/src/features/orders/services/seller-order.api.js`.
- Trong `OrderDetailModal.jsx`: khi mở modal chi tiết đơn hàng, gọi `getSellerOrderShipment(order.id)` (với `AbortController`), hiển thị Loading / Chưa có vận đơn (`404`) / Lỗi (`403`/`500` + Retry) / Dữ liệu vận đơn thật (`carrier`, `tracking_code`, `status`, `estimated_delivery`, `timeline`). Gỡ bỏ dòng hardcode `'GHN Express · Lấy hàng hôm nay 14:00 – 18:00'`.
- Trong `PrepareShipmentModal.jsx`: thay `window.alert()` bằng inline error banner.

### Phase 8-9 — Kiểm tra chất lượng, Lint, Build & Báo cáo cuối (07–11)
- Chạy `npm run lint`, `npm run build:remotes`, `npm run build -w @taca/shell`.
- Cập nhật `07_IMPLEMENTATION_REPORT.md`, `08_UI_UX_AUDIT.md`, `09_CODE_QUALITY_PERFORMANCE.md`, `10_TEST_REPORT.md`, `11_FINAL_AUDIT.md`.
