# 08 — AUDIT UI/UX (TRƯỚC VÀ SAU CHỈNH SỬA)

> **Phạm vi:** Đánh giá qua source code JSX và Tailwind CSS (chưa chạy browser runtime với Backend/Gateway).

## 1. So sánh Trước và Sau chỉnh sửa

| Thành phần UI | Trước chỉnh sửa | Sau chỉnh sửa |
|---|---|---|
| **Buyer: Khối Thông tin vận chuyển (`OrderDetailPage.jsx`)** | - Hiện khung trắng khi chưa có vận đơn (`404` trả `{ notCreated: true }`).<br>- Hiện raw `shipment.status` (`IN_TRANSIT`).<br>- Đọc `carrier_name` (`undefined` trên BE thật).<br>- Không báo lỗi khi `403`/`500`. | - Hiện đúng `"Người bán đang chuẩn bị hàng"` khi `404`.<br>- Badge trạng thái tiếng Việt + màu sắc cho đủ 7 `ShipmentStatus`.<br>- Map tên hãng từ `shipment.carrier`.<br>- Hiện banner lỗi + nút `Thử lại` khi API lỗi. |
| **Buyer: Timeline đơn hàng (`OrderDetailPage.jsx`)** | Hardcode `'27/08 10:30'`, `'27/08 10:45'`, `'28/08 08:15'`, `'29/08 14:20'` khi thiếu timestamp. | Chỉ hiển thị thời gian thật từ API, không bịa ngày giờ giả. |
| **Seller: Mục Giao hàng (`OrderDetailModal.jsx`)** | Hardcode `'GHN Express · Lấy hàng hôm nay 14:00 – 18:00'`, `'Nguyễn Minh Anh'`, `'0909 123 456'`. | Hiển thị Loading, Chưa tạo vận đơn (`404`), Lỗi + Retry, hoặc dữ liệu vận đơn thật (`carrier`, `tracking_code`, `status` badge, `estimated_delivery`, `timeline`). |
| **Seller: `PrepareShipmentModal.jsx`** | Dùng `window.alert()` khi chưa tick đóng gói. | Hiển thị `errorMessage` inline trong modal. |

## 2. Responsive & Tính nhất quán
- Buyer & Seller đều dùng chung `getShipmentStatusInfo` và `getCarrierDisplayName` từ `shared/utils/shipment.js`, đảm bảo đồng bộ màu sắc, nhãn trạng thái và tên đơn vị vận chuyển trên toàn sàn.
- Layout trong `OrderDetailPage.jsx` (`grid-cols-1 md:grid-cols-2`) và `OrderDetailModal.jsx` (`max-w-[760px] max-h-[90vh] overflow-y-auto`) giữ nguyên cấu trúc responsive hiện có.
