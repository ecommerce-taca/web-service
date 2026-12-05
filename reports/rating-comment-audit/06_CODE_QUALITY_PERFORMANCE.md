# 06 — ĐÁNH GIÁ CHẤT LƯỢNG CODE & HIỆU NĂNG

---

## 1. Kiến trúc & Tách lớp (Service / Hook / UI)

- **Điểm tốt:** FE tách được `review.api.js` khỏi các Presentational Components (`ProductReviews.jsx`, `ReviewFormModal.jsx`), sử dụng chung `apiClient` (`shared/utils/api-client.js`) có sẵn Bearer token interceptor và refresh token queue.
- **Điểm yếu:**
  - Chưa có Custom Hook riêng (ví dụ `useProductReviews.js`, `useMyReviews.js`) — logic fetch, filter, pagination và error state nằm trực tiếp trong `ProductReviews.jsx` và `ReviewsPage.jsx`.
  - Không dùng thư viện cache (React Query / SWR), mỗi lần chuyển tab hoặc quay lại trang đều gọi lại API.
  - Không có type safety (dự án dùng JavaScript thuần); `ProductReviews.jsx` và `ReviewFormModal.jsx` có khai báo `PropTypes`, nhưng `ReviewsPage.jsx` chưa validate cấu trúc item truyền vào `ReviewFormModal`.

---

## 2. Phát hiện lỗi kỹ thuật & Code Smell (có bằng chứng)

1. **Phụ thuộc `localStorage` làm nguồn dữ liệu chính (`review.api.js:3-23, 167-184, 218-220`):**
   - `taca_buyer_submitted_reviews` được dùng để lưu danh sách review của buyer và lọc trùng ở `ReviewsPage.jsx:28,39-41,62-75`.
   - **Rủi ro bảo mật / dữ liệu:** Khi user đăng xuất (`AuthProvider.jsx:42-53`), `taca_buyer_submitted_reviews` **không bị xóa**, dẫn đến tài khoản B đăng nhập trên cùng trình duyệt sẽ thấy đánh giá của tài khoản A.
2. **Dead fallback / Mock data lẫn trong code production (`review.api.js:26-77`, `order.api.js:33-82`):**
   - `DEFAULT_PRODUCT_REVIEWS` vẫn nằm trực tiếp trong `review.api.js` (chỉ chạy khi `isMockMode() === true`, nhưng làm phình bundle và dễ gây nhầm lẫn).
3. **Hardcode điểm đánh giá giả (`ProductReviews.jsx:9,35,81,88` & `ProductPurchase.jsx:199`):**
   - Dùng `|| 4.9` và `? ... : '5.0'` khiến giá trị `0` hợp lệ bị biến thành `4.9` hoặc `5.0`.
4. **Race condition & thiếu AbortController (`ProductReviews.jsx:20-54`):**
   - Khi người dùng bấm đổi filter sao (`5 sao` → `4 sao` → `3 sao`) liên tục, `fetchReviews` không hủy request cũ (`AbortController`), nên response chậm từ request trước có thể ghi đè lên state của request mới nhất.
5. **Unnecessary re-render & dependency bug (`ProductReviews.jsx:50`):**
   - `fetchReviews` phụ thuộc vào `rating` prop dù bên trong hàm chỉ dùng `rating` làm giá trị fallback khi `resData.aggregate` thiếu (trường hợp rất hiếm).
6. **Bug logic kiểm tra trùng review (`ReviewsPage.jsx:39-41`):**
   - `r.order_id === orderId && (r.product_id === productId || r.sku_id === skuId)` — nếu một đơn hàng có 2 sản phẩm khác nhau cùng fallback `sku_id === 'DEFAULT'`, đánh giá sản phẩm 1 sẽ làm sản phẩm 2 biến mất khỏi tab `"Chưa đánh giá"`.
7. **State Modal không reset (`ReviewFormModal.jsx:9-10`):**
   - `rating` và `content` khởi tạo bằng `useState(5)` và `useState('')`. Hiện tại `ReviewsPage.jsx:197` mount có điều kiện `{selectedReview && <ReviewFormModal ... />}`, nhưng nếu sau này truyền `isOpen={false}` mà vẫn giữ mount, state cũ sẽ bị giữ lại.
8. **Chưa tuân thủ quy chuẩn Error Handling toàn dự án:**
   - `ReviewsPage.jsx:77-79` nuốt lỗi trong `catch` (`setReviews([])`) mà không lưu `error` state để hiển thị thông báo + nút Retry như quy định trong `AGENTS.md` §6.2.
   - `ReviewFormModal.jsx:29,33` dùng `window.alert()` thay vì UI feedback chuẩn và đọc sai đường dẫn `error?.response?.data?.message` thay vì `error?.response?.data?.error?.message`.
9. **Inline prop fallback sai thực tế (`OrderDetailPage.jsx:286,289,292`):**
   - Không thuộc Rating nhưng liên quan trang có nút đánh giá: hardcode `'Nguyễn Minh Anh'` nếu thiếu địa chỉ.

---

## 3. Khả năng bảo trì & mở rộng

- **Hiện tại:** Rất khó mở rộng sang Edit/Delete/Media Upload/Seller Reply vì `review.api.js` đang gắn chặt với `localStorage` và `ReviewsPage.jsx` không tách riêng component `ReviewPendingCard` / `ReviewCompletedCard`.
- **Khuyến nghị:** Tách `review.api.js` thành pure HTTP service (bỏ `localStorage` ở non-mock mode), tạo custom hook `useProductReviews`, và chuẩn hóa error extractor đọc `error?.response?.data?.error`.
