# 10 — BÁO CÁO KIỂM THỬ (TEST REPORT)

## 1. Kiểm tra kỹ thuật đã thực thi (Sau chỉnh sửa cuối)

| Check ID | Lệnh kiểm tra | Kết quả thực tế | Trạng thái |
|---|---|---|---|
| **CHK-01** | `npm run lint` (`eslint .` trên 5 workspaces) | Exit code `0`, 0 errors, 0 warnings | **PASS** |
| **CHK-02** | `npm run build:remotes` (`@taca/buyer`, `@taca/seller`, `@taca/admin`) | Built thành công | **PASS** |
| **CHK-03** | `npm run build -w @taca/shell` | Built thành công (`✓ built in 4.56s`) | **PASS** |

---

## 2. Test Cases Chức năng, API, Negative & Regression

> **Lưu ý:** Chưa có môi trường runtime kết hợp Kong API Gateway + `shipment-service` + `order-commerce-service`, nên các test case runtime dưới đây ở trạng thái **`NOT TESTED`**.

| ID | Nhóm | Scenario | Steps | Expected | Actual | Status |
|---|---|---|---|---|---|---|
| **SHP-TC-01** | API / Buyer | Buyer xem đơn hàng đã tạo vận đơn | Mở `/account/orders/:id` có vận đơn `IN_TRANSIT` | Gọi `GET /api/v1/orders/:id/shipment`, hiện tên hãng từ `carrier`, `tracking_code`, badge `Đang trung chuyển`, `estimated_delivery`, `timeline` | *(Chưa chạy runtime)* | **NOT TESTED** |
| **SHP-TC-02** | Negative / Buyer | Buyer xem đơn hàng chưa tạo vận đơn (`404`) | Mở `/account/orders/:id` khi `shipment-service` trả `404 SHIPMENT_NOT_FOUND` | `shipmentApi` trả `null`, UI hiện `"Người bán đang chuẩn bị hàng"` | *(Chưa chạy runtime)* | **NOT TESTED** |
| **SHP-TC-03** | Negative / Auth | Buyer xem đơn hàng của người khác (`403`) | Gọi `GET /orders/:id/shipment` với JWT Buyer B cho đơn của Buyer A | Hiển thị thông báo `"Bạn không có quyền xem thông tin vận đơn này."` + nút `Thử lại` | *(Chưa chạy runtime)* | **NOT TESTED** |
| **SHP-TC-04** | API / Seller | Seller xem chi tiết vận đơn trong `OrderDetailModal` | Mở `OrdersPage` → click `Chi tiết` đơn hàng | Gọi `GET /api/v1/seller/orders/:id/shipment`, hiện carrier, status badge, tracking code và timeline | *(Chưa chạy runtime)* | **NOT TESTED** |
| **SHP-TC-05** | Negative / Seller | Seller xem đơn chưa có vận đơn (`404`) | Mở `OrderDetailModal` đơn `PENDING` | Hiển thị `"Đơn hàng chưa tạo vận đơn trên hệ thống vận chuyển."` | *(Chưa chạy runtime)* | **NOT TESTED** |
| **SHP-TC-06** | Functional / Seller | Seller chuẩn bị hàng chưa tick xác nhận | Mở `PrepareShipmentModal`, bấm `Xác nhận sẵn sàng bàn giao` khi chưa tick checkbox | Hiện lỗi inline (không dùng `window.alert`) | *(Chưa chạy runtime)* | **NOT TESTED** |
| **SHP-TC-07** | Regression | Kiểm tra Checkout, Cart, Order, Review không bị ảnh hưởng | Chạy lint & full monorepo build | Không lỗi build/lint ở Buyer, Seller, Admin, Shell | `lint`, `build:remotes`, `build -w @taca/shell` đều PASS | **PASS** *(Static/Build)* |
