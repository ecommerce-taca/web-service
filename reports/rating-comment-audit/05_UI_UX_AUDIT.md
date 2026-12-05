# 05 — AUDIT UI/UX (ĐÁNH GIÁ TỪ SOURCE CODE)

> **Lưu ý phạm vi:** Đánh giá dưới đây được thực hiện dựa trên **đọc mã nguồn JSX và Tailwind CSS** (chưa chạy browser runtime hoặc chụp ảnh màn hình).

---

## 1. Bố cục & Thứ tự thông tin (`ProductDetailPage.jsx`)

- **Vị trí (`ProductDetailPage.jsx:94-119`):** Khu vực `<ProductReviews />` đặt ở cuối trang chi tiết sản phẩm, ngay dưới `<ProductContentTabs />`.
- **Điểm bất hợp lý (`ProductContentTabs.jsx:48-56, 84-88`):**
  - `ProductContentTabs` có 3 tab: `Mô tả`, `Thông số kỹ thuật`, `Đánh giá ({reviewCount})`.
  - Khi người dùng bấm vào tab `Đánh giá`, nội dung chỉ hiện một dòng chữ tĩnh: `"Vui lòng xem chi tiết phần đánh giá bên dưới."` — tạo trải nghiệm cụt (dead-end tab) vì `<ProductReviews />` đã nằm luôn bên dưới.
  - **Đề xuất:** Bỏ tab `Đánh giá` thừa hoặc cuộn mượt (`scrollIntoView`) xuống `#product-reviews` khi click.

---

## 2. Đánh giá từng thành phần UI

| Thành phần | File | Đánh giá chi tiết |
|---|---|---|
| **Star Rating & Summary** | `ProductReviews.jsx:79-118`, `ProductPurchase.jsx:197-203` | Giao diện rõ ràng (số điểm `44px`, 5 sao, 5 thanh phân bố %). **Lỗi UX nghiêm trọng:** Khi sản phẩm chưa có đánh giá (`avg = 0`), hiển thị thành `5.0` sao (`ProductReviews.jsx:81`) và `4.9` sao (`ProductPurchase.jsx:199`). Thanh phân bố không hiển thị số lượng cụ thể (chỉ hiện `%`). |
| **Filter Chips** | `ProductReviews.jsx:121-176` | Bố cục flex-wrap gọn. **Lỗi tương tác:** Bấm chọn `5 sao`..`1 sao` tự động tắt `Có hình ảnh` (`setWithMediaOnly(false)`), nhưng bấm `Có hình ảnh` lại giữ nguyên số sao đang chọn — hành vi không nhất quán. Thiếu bộ lọc sắp xếp (`Mới nhất` / `Đánh giá cao nhất`). |
| **Review Card** | `ProductReviews.jsx:195-289` | Hiển thị đủ tên, sao, ngày, badge `Đã mua hàng`, phân loại, nội dung, ảnh `88x88px`, seller reply. **Thành phần thừa:** Nút `"Hữu ích"` (`ThumbsUp`, dòng 281-287) không có `onClick`, bấm vào không có tác dụng (Backend cũng không hỗ trợ). Ảnh review không có lightbox/zoom khi click. |
| **Pagination** | `ProductReviews.jsx:299-319` | Dùng `totalCount > 10` và `page * 10 >= totalCount` (khớp `size: 10`), có `disabled:opacity-40`. Thiếu `disabled:cursor-not-allowed` (vẫn giữ `cursor-pointer` khi disabled). |
| **ReviewsPage (`/account/reviews`)** | `ReviewsPage.jsx:89-207` | Chia 2 tab `"Chưa đánh giá"` / `"Đã đánh giá"` trực quan. **Thiếu điểm truy cập:** Tab `"Đã đánh giá"` không có nút Sửa / Xóa dù Backend có API. Không có thông báo lỗi khi `orderApi.getOrders` thất bại. |
| **ReviewFormModal** | `ReviewFormModal.jsx:42-99` | Hiển thị thông tin sản phẩm + phân loại + chọn 1–5 sao có label cảm xúc (`Tuyệt vời` → `Rất tệ`). **Lỗi UX:** Dùng `window.alert()` thay vì toast/inline alert; label gợi ý `"tối thiểu 15 ký tự"` ép người dùng phải gõ dài dù Backend cho phép bỏ trống `comment`; không có bộ đếm ký tự (max `5000`); không reset `rating`/`content` khi mở modal cho sản phẩm khác nếu component không unmount. |
| **OrderCard & OrderDetailPage** | `OrderCard.jsx:149-165`, `OrderDetailPage.jsx:450-458` | Chỉ hiện nút `"Đánh giá"` khi `status === 'COMPLETED'`, thiếu `'DELIVERED'`. Khi bấm chỉ chuyển về `/account/reviews` chứ không mở thẳng form đánh giá cho đơn hàng đang xem. |

---

## 3. Responsive (Đánh giá từ Tailwind classes)

- **Mobile (`< 640px`):** `ProductReviews.jsx` chuyển `lg:flex-row` thành `flex-col`, bộ lọc dùng `flex-wrap`, ảnh review có `overflow-x-auto` tránh tràn ngang. `ReviewsPage.jsx` chuyển item card từ `flex-col` sang `sm:flex-row`.
- **Tablet / Desktop (`sm:`, `lg:`):** Phân bổ 2 cột hợp lý giữa khối tổng quan sao và khối filter.
- **Điểm cần lưu ý:** Trên mobile, `ProductReviews.jsx:79` dùng `min-w-[120px]` và `w-full sm:w-[200px]` cho thanh progress bar — bố cục an toàn, không bị vỡ khung. Tuy nhiên `OrderDetailPage.jsx` và `AccountSidebar.jsx` đã xử lý scroll ngang tốt cho thanh tab.
