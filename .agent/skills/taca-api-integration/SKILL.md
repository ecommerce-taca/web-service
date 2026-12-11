---
name: taca-api-integration
description: >-
  Quy chuẩn tích hợp API Gateway (/api/v1) trong Taca Ecommerce Frontend. Kích hoạt khi tạo mới hoặc chỉnh sửa *.api.js, kết nối endpoint mới, xử lý Idempotency-Key, optimistic locking (version), Step-Up MFA hoặc 4 trạng thái UI (Loading, Success, Empty, Error).
---

# Taca API Integration Skill

## 1. Kiến trúc phân tầng bắt buộc

```text
UI Component -> Custom Hook -> Feature API Service (*.api.js) -> shared/utils/api-client.js -> API Gateway (/api/v1)
```

- **Không bao giờ** gọi `fetch()` hoặc `axios` trực tiếp trong React component.
- **Không bao giờ** gọi thẳng port nội bộ của microservice; mọi request phải đi qua `apiClient` với prefix `/api/v1`.

## 2. Quy chuẩn Request & Headers

- `apiClient` tự động gắn `Authorization: Bearer <JWT>` và `X-Request-ID`.
- **Các thao tác tạo/sửa nhạy cảm** (đặt hàng `/checkout`, thêm giỏ hàng `/cart/items`, điều chỉnh tồn kho `/seller/inventory/*/adjust`, rút tiền `/seller/payouts`, duyệt đơn hàng loạt `/seller/orders/bulk-accept`) **bắt buộc** truyền header `Idempotency-Key` (UUID).
- **Thao tác Admin nhạy cảm** (duyệt/từ chối KYC, tạo/sửa voucher sàn, cấu hình phí/thuế): hỗ trợ truyền `X-MFA-Step-Up` khi backend yêu cầu (`428` / `403`).
- **Optimistic Locking**: Các endpoint cập nhật SPU, SKU, Inventory, Order Fulfill cần gửi kèm `version` hiện tại.

## 3. Envelope & Xử lý lỗi

- Backend trả về `{ data, meta }` khi thành công và `{ error: { code, message, details, trace_id } }` khi lỗi.
- Luôn hỗ trợ cả `VITE_USE_MOCK=true` (fallback mock nội bộ) và `VITE_USE_MOCK=false` (live Gateway) trong các file `*.api.js`.
- Mọi màn hình tiêu thụ API phải xử lý đủ 4 trạng thái: `Loading`, `Success`, `Empty`, `Error` (kèm nút Retry).

## 4. Tài liệu tham chiếu

- Tổng quan & danh sách 10 services: [docs/api/overview.md](../../docs/api/overview.md)
- Hợp đồng request/response: [docs/api/api-contract.md](../../docs/api/api-contract.md)
- Mã lỗi chuẩn: [docs/api/error-handling.md](../../docs/api/error-handling.md)
