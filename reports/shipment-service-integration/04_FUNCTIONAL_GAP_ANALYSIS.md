# 04 — PHÂN TÍCH KHOẢNG TRỐNG CHỨC NĂNG (FUNCTIONAL GAP ANALYSIS)

## 1. Khoảng trống theo vai trò

| Vai trò | Chức năng Backend hỗ trợ | Trạng thái FE (Trước sửa) | Vấn đề cụ thể | Mức độ |
|---|---|---|---|---|
| **Buyer** | Xem chi tiết vận đơn & timeline (`GET /orders/{orderId}/shipment`) | Đã có UI nhưng lỗi logic | 1. Khi BE trả `404` (chưa tạo vận đơn), `{ notCreated: true }` bị coi là truthy → hiện khung trắng thay vì `"Người bán đang chuẩn bị hàng"`.<br>2. Đọc `carrier_name` (BE không trả) thay vì map từ `carrier`.<br>3. Chưa map 7 trạng thái `ShipmentStatus`.<br>4. Nuốt lỗi `403`/`500` không báo người dùng. | **P0 / P1** |
| **Seller** | Xem chi tiết vận đơn & timeline thuộc shop (`GET /seller/orders/{orderId}/shipment`) | **Thiếu hoàn toàn** | `OrderDetailModal.jsx:129-131` hardcode `GHN Express · Lấy hàng hôm nay 14:00 – 18:00`. Chưa gọi API thật để lấy `tracking_code`, `status`, `estimated_delivery`, `timeline`. | **P1** |
| **Admin** | `TrustedContextFilter` cho phép `ADMIN`/`SUPER_ADMIN` đọc tracking | Không có trang Order trong Admin v1 | Theo `api-gateway.md` §5 #9, Admin v1 chưa quản lý đơn hàng. Không cần dựng thêm UI thừa. | **NOT_REQUIRED** |

## 2. Chức năng thuộc service khác (KHÔNG được xóa)
- `PrepareShipmentModal.jsx` + `getShipmentCarriers` (`GET /seller/orders/{orderId}/shipment/carriers`) + `fulfillSellerOrder` (`PATCH /seller/orders/{orderId}/fulfill`) thuộc **Order-Commerce Service** (được xác nhận trong `shipment-service/README.md` §7 và `docs/api/shipment.md` §4). Giữ nguyên, chỉ sửa UX `window.alert()` trong `PrepareShipmentModal.jsx`.
- `CheckoutPage.jsx` gửi `shipping_fee` vào `POST /checkout` thuộc **Checkout / Order-Commerce Service**. Giữ nguyên.

## 3. Chức năng / Dữ liệu dư thừa hoặc hardcode cần xử lý
- `OrderDetailPage.jsx:132-135`: Hardcode ngày giờ giả (`'27/08 10:30'`, `'28/08 08:15'`, `'29/08 14:20'`) khi thiếu timestamp từ API Order.
- `OrderDetailModal.jsx:130`: Hardcode `'GHN Express · Lấy hàng hôm nay 14:00 – 18:00'`.
- `shipment.api.js:31`: Mock data chứa `carrier_name` không có trong response BE thật (`ShipmentCommandService.view()`).
