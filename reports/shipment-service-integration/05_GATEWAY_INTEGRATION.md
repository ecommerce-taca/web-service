# 05 — KIỂM TRA TƯƠNG THÍCH API GATEWAY

- **Nguồn đối chiếu:** `ecommerce-taca/docs` (`main`) → `api-gateway-docs/docs/api/api-gateway.md` (§1.3 route #15, §2 #15, §3.5).
- **Trạng thái Gateway:** Chưa có repo Gateway triển khai; đặc tả thiết kế dùng **Kong Gateway 3.x OSS** (DB-less + decK).
- **Local Dev Proxy:** `apps/buyer/vite.config.js:26-31`, `apps/seller/vite.config.js` và `apps/shell/vite.config.js:25-30` proxy `/api` → `http://localhost:8090`, kết hợp `apiClient` (`baseURL: '/api/v1'`).

## Đối chiếu Route & Headers

| Tuyến API | Đường dẫn FE gọi (`apiClient`) | Đường dẫn qua Gateway | Upstream | Quyền & Headers Gateway inject | Timeout & Retry |
|---|---|---|---|---|---|
| Buyer Tracking | `GET /orders/{orderId}/shipment` | `GET /api/v1/orders/{orderId}/shipment` (`strip_path = false`) | `shipment-service` | JWT Bearer → `X-User-ID`, `X-User-Roles` (có `BUYER`) | `10s`, GET tối đa 1 lần |
| Seller Tracking | `GET /seller/orders/{orderId}/shipment` | `GET /api/v1/seller/orders/{orderId}/shipment` (`strip_path = false`) | `shipment-service` | JWT Bearer → `X-User-ID`, `X-User-Roles` (`SELLER`/`SELLER_STAFF`/`SHOP_STAFF`), `X-User-Shop-Scope`, `X-User-Permissions` | `10s`, GET tối đa 1 lần |
| Seller Carriers (Order Façade) | `GET /seller/orders/{orderId}/shipment/carriers` | `GET /api/v1/seller/orders/{orderId}/shipment/carriers` | `order-service` | JWT Bearer → `X-User-ID`, `X-User-Roles`, `X-User-Shop-Scope` | `10s` |

## Lưu ý bảo mật & tương thích
1. `TrustedContextFilter.java:70-85` của `shipment-service` bắt buộc nhận `X-User-ID` và `X-User-Roles` (và `X-User-Shop-Scope` với `/seller/`). FE **không** tự gửi các header này; chỉ gửi `Authorization: Bearer <JWT>` qua `apiClient` để Gateway xác thực và inject.
2. Gateway giữ nguyên lỗi 4xx từ `shipment-service` (`{ error: { code, message, details, trace_id } }`).
3. Mọi đường dẫn `/api/v1/internal/**` tuyệt đối không được expose qua Gateway và FE không được gọi.
