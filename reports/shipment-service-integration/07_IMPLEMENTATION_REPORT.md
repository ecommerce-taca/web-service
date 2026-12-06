# 07 — BÁO CÁO TRIỂN KHAI CHỈNH SỬA (IMPLEMENTATION REPORT)

## Các file đã tạo / chỉnh sửa

| Phase | File | Thay đổi thực tế |
|---|---|---|
| **5.1** | `shared/utils/shipment.js` *(tạo mới)* | Định nghĩa `SHIPMENT_STATUS_META` (7 trạng thái từ `ShipmentStatus.java`), `getShipmentStatusInfo()`, `CARRIER_LABELS` (`GHN`, `SPX`, `J&T`, `MOCK` từ `Carrier.java`), `getCarrierDisplayName()`, và `extractShipmentErrorMessage()` (đọc `{ error: { code, message, details, trace_id } }`). |
| **5.1** | `apps/buyer/src/features/account/services/shipment.api.js` | Hỗ trợ `AbortSignal`, trả `null` khi `404 SHIPMENT_NOT_FOUND` (bỏ `{ notCreated: true }`), bỏ `carrier_name` giả khỏi mock data để khớp `ShipmentCommandService.view()`. |
| **5.2** | `apps/buyer/src/features/account/pages/OrderDetailPage.jsx` | Dùng `AbortController`, kiểm tra `shipment && !shipment.notCreated`, bắt lỗi non-404 kèm nút `Thử lại`, hiển thị badge 7 trạng thái tiếng Việt + tên hãng từ `carrier`, gỡ bỏ 4 ngày giờ hardcode giả (`'27/08 10:30'`, ...) ở `timelineSteps`. |
| **5.3** | `apps/seller/src/features/orders/services/seller-order.api.js` | Bổ sung `getSellerOrderShipment(orderId, { signal })` gọi `GET /api/v1/seller/orders/{orderId}/shipment`, xử lý `404` trả `null`. |
| **5.3** | `apps/seller/src/features/orders/components/OrderDetailModal.jsx` | Gọi `getSellerOrderShipment` khi mở modal với `AbortController`, hiển thị Loading / Error + Retry / Chưa tạo vận đơn / Thông tin vận đơn thật (`carrier`, `tracking_code`, `status`, `estimated_delivery`, `timeline`), xóa dòng hardcode `'GHN Express · Lấy hàng hôm nay 14:00 – 18:00'`. |
| **5.3** | `apps/seller/src/features/orders/components/PrepareShipmentModal.jsx` | Thay `window.alert()` khi validate đóng gói / carrier bằng `setErrorMessage()` inline. |

## Vấn đề đã giải quyết
- Khắc phục hoàn toàn lỗi Buyer `OrderDetailPage` hiển thị khung trắng khi BE trả `404` (`{ notCreated: true }` truthy).
- Đồng bộ 100% Buyer & Seller tracking với `ShipmentController.buyer` và `ShipmentController.seller`.
- Không sửa Backend, không thêm API giả, không xóa các hàm thuộc Order-Commerce (`getShipmentCarriers`, `fulfillSellerOrder`).

## Kiểm tra kỹ thuật sau chỉnh sửa
- `npm run lint`: **PASS** (0 errors, 0 warnings across `@taca/admin`, `@taca/buyer`, `@taca/landing`, `@taca/seller`, `@taca/shell`).
- `npm run build:remotes`: **PASS**.
- `npm run build -w @taca/shell`: **PASS**.
