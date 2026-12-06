# 02 — AUDIT FRONTEND HIỆN TẠI (TRƯỚC CHỈNH SỬA)

- **Repository:** `https://github.com/ecommerce-taca/web-service.git` (`d:\di_hoc\taca_ecommerce`)
- **Branch:** `develop`
- **Commit SHA:** `340ca8edfccddfb7cc1b71c4ce18ca69703a2ff3`

---

## 1. Thành phần liên quan Shipment trên FE

| App | File | Vai trò hiện tại |
|---|---|---|
| **Buyer** | `apps/buyer/src/features/account/services/shipment.api.js` | Chứa `shipmentApi.getOrderShipment(orderId)` gọi `GET /orders/${orderId}/shipment`. |
| **Buyer** | `apps/buyer/src/features/account/pages/OrderDetailPage.jsx` | Gọi `shipmentApi.getOrderShipment(id)` song song với `orderApi.getOrderDetail(id)` và render khối `"Thông tin vận chuyển"`. |
| **Buyer** | `apps/buyer/src/features/checkout/pages/CheckoutPage.jsx` | Tính `shippingFee` cục bộ (`subtotal >= 5000000 ? 0 : 30000`) và gửi `shipping_fee` vào `POST /checkout` (thuộc `checkout-service` / `order-commerce`, không gọi `shipment-service` trực tiếp). |
| **Seller** | `apps/seller/src/features/orders/services/seller-order.api.js` | Có `getShipmentCarriers(orderId)` (`GET /seller/orders/${orderId}/shipment/carriers` — thuộc façade Order-Commerce) và `fulfillSellerOrder`. **Thiếu** `getSellerOrderShipment(orderId)` (`GET /seller/orders/${orderId}/shipment`). |
| **Seller** | `apps/seller/src/features/orders/components/OrderDetailModal.jsx` | Hiển thị mục `"GIAO HÀNG"` nhưng **hardcode** `order.carrier || 'GHN Express' · Lấy hàng hôm nay 14:00 – 18:00`, không gọi API tracking thật. |
| **Seller** | `apps/seller/src/features/orders/components/PrepareShipmentModal.jsx` | Gọi `getShipmentCarriers(order.id)` để chọn hãng vận chuyển khi bàn giao hàng (thuộc Order-Commerce façade). Dùng `window.alert()` khi validate. |
| **Admin** | `apps/admin/src/*` | Không có trang quản lý Order/Shipment (theo thiết kế v1 trong `api-gateway.md` §5 #9). |

---

## 2. Truy vết luồng & Lỗi phát hiện trước chỉnh sửa

### 2.1. Buyer: `OrderDetailPage.jsx` + `shipment.api.js`
1. **Lỗi P0 — Xử lý `404 SHIPMENT_NOT_FOUND` làm gãy UI fallback (`shipment.api.js:17-19` → `OrderDetailPage.jsx:58, 311`):**
   - Khi Backend trả `404`, `shipment.api.js` trả `createResponseEnvelope({ notCreated: true })`.
   - `OrderDetailPage.jsx:58` gán `setShipment(unwrapApiResponse(shipmentRes.value) || null)` → `shipment` mang giá trị `{ notCreated: true }` (truthy).
   - `OrderDetailPage.jsx:311` kiểm tra `{shipment ? (...) : (...)}` → nhảy nhầm vào nhánh đã có vận đơn và hiển thị card rỗng không có tên hãng, mã vận đơn hay timeline thay vì thông báo `"Người bán đang chuẩn bị hàng"`.
2. **Lỗi P1 — Đọc field `carrier_name` không tồn tại & thiếu map `ShipmentStatus` (`OrderDetailPage.jsx:304-316`):**
   - Backend chỉ trả `carrier` (`'GHN' | 'SPX' | 'J&T' | 'MOCK'`), không trả `carrier_name`.
   - `shipment.status` hiển thị thô tiếng Anh viết thường (`created`, `in_transit`, `pending_reconciliation`) thay vì nhãn tiếng Việt + màu sắc tương ứng 7 trạng thái BE.
3. **Lỗi P1 — Nuốt lỗi không phải 404 (`OrderDetailPage.jsx:57-59`):**
   - Nếu `shipmentApi.getOrderShipment` trả `403` hoặc `500`, `Promise.allSettled` bỏ qua không hiển thị thông báo lỗi hay nút tải lại thông tin vận chuyển.
4. **Lỗi P2 — Hardcode thời gian giả ở Timeline đơn hàng (`OrderDetailPage.jsx:132-135`):**
   - Dùng fallback `'27/08 10:30'`, `'27/08 10:45'`, `'28/08 08:15'`, `'29/08 14:20'` khi các trường timestamp bị thiếu.
   - `shipment.api.js` chưa hỗ trợ `AbortController` (`signal`).

### 2.2. Seller: `seller-order.api.js` + `OrderDetailModal.jsx`
1. **Lỗi P1 — Thiếu tích hợp `GET /api/v1/seller/orders/{orderId}/shipment`:**
   - Seller chưa có hàm API và chưa gọi endpoint xem chi tiết vận đơn của `shipment-service`.
   - `OrderDetailModal.jsx:129-131` hardcode `GHN Express · Lấy hàng hôm nay 14:00 – 18:00`, không hiển thị `tracking_code`, `status`, `estimated_delivery`, hay `timeline` thực tế.
2. **Lỗi P2 — `PrepareShipmentModal.jsx:52,57`:**
   - Dùng `window.alert()` thay vì inline error state khi chưa tick đóng gói hoặc hãng không khả dụng.
