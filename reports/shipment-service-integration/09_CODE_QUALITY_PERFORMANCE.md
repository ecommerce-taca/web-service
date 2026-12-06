# 09 — ĐÁNH GIÁ CHẤT LƯỢNG CODE & HIỆU NĂNG

## 1. Các vấn đề đã khắc phục
1. **Loại bỏ logic trùng lặp (DRY):** Tập trung `SHIPMENT_STATUS_META`, `CARRIER_LABELS`, và `extractShipmentErrorMessage` vào `shared/utils/shipment.js` dùng chung cho `@taca/buyer` và `@taca/seller`.
2. **Chống Race Condition & Memory Leak:** Cả `OrderDetailPage.jsx` và `OrderDetailModal.jsx` đều dùng `AbortController` (`controller.abort()`) + cờ `ignore` trong `useEffect` cleanup khi đóng modal hoặc đổi `orderId`.
3. **Tuân thủ React Compiler ESLint rules:** `OrderDetailModal.jsx` tránh gọi `setState` đồng bộ trong `useEffect` (`react-hooks/set-state-in-effect`) và không phá vỡ memoization.
4. **Không N+1 / Over-fetching:** `OrderDetailPage.jsx` gọi song song `orderApi.getOrderDetail` và `shipmentApi.getOrderShipment` bằng `Promise.allSettled`; `OrderDetailModal.jsx` chỉ gọi `getSellerOrderShipment` khi modal thực sự mở (`isOpen && orderId`).

## 2. Giới hạn còn tồn tại (ngoài phạm vi Shipment Service)
- `OrderDetailModal.jsx` vẫn nhận dữ liệu `order` từ danh sách `OrdersPage.jsx` (nơi một số trường mock/fallback như địa chỉ vẫn tồn tại khi `isMockMode() === true`).
- `CheckoutPage.jsx` tính `shippingFee` cố định ở client (`30000` / `0`) thay vì gọi API quote từ `checkout-service` / `order-commerce-service` (vì `POST /internal/shipping/quote` của `shipment-service` là API nội bộ).
