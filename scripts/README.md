# Bộ Script Seed & Test Chức Năng Toàn Bộ Services (API Gateway)

Bộ script Node.js (zero external dependencies) gọi trực tiếp **API Gateway** (`/api/v1`) để seed dữ liệu **đa ngành hàng** và kiểm thử chức năng cho toàn bộ 11 nhóm service trong hệ thống Taca Ecommerce.

## 1. Cấu trúc thư mục

- `scripts/run-all.mjs`: Runner tổng hợp chạy tuần tự 11 service và in báo cáo `PASS / SKIP / FAIL`.
- `scripts/data/categories.mjs`: 7 danh mục đa ngành hàng (Điện tử, Thời trang, Mỹ phẩm, Nhà cửa & Đời sống, Sách & Văn phòng phẩm, Thể thao & Dã ngoại, Thực phẩm & Đồ uống).
- `scripts/data/products.mjs`: 15 SPU tổng hợp đa ngành hàng kèm ma trận biến thể SKU, giá, mô tả.
- `scripts/services/`:
  1. `01-auth-user.mjs` — Đăng ký/đăng nhập (Buyer, Seller, Admin), Profile, Địa chỉ VN, Đăng ký Seller.
  2. `02-admin-kyc.mjs` — Danh sách, chi tiết và duyệt KYC Shop phía Admin.
  3. `03-product-catalog.mjs` — Seed 7 danh mục + 15 sản phẩm đa ngành hàng + SKU matrix + Publish + Admin catalog.
  4. `04-inventory.mjs` — Tồn kho Seller, điều chỉnh tồn kho (optimistic lock + `Idempotency-Key`), đối soát Admin.
  5. `05-search.mjs` — Gợi ý từ khóa (`/search/suggest`) và tìm kiếm/lọc giá đa ngành (`/products/search`).
  6. `06-voucher.mjs` — Tạo voucher sàn (Admin), voucher shop (Seller), danh sách & validate voucher (Buyer).
  7. `07-cart-order.mjs` — Giỏ hàng, Checkout Preview, Đặt hàng COD (`Idempotency-Key`), Danh sách đơn Buyer/Seller & Fulfill.
  8. `08-payment-finance.mjs` — Ví Seller, Sổ cái, Doanh thu, Payouts, Đối soát/Phí/Thuế/Settlements phía Admin, Payment polling.
  9. `09-shipment.mjs` — Đơn vị vận chuyển, Vận đơn Seller, Hành trình giao hàng Buyer.
  10. `10-rating-comment.mjs` — Đánh giá công khai theo sản phẩm & gửi đánh giá phía Buyer.
  11. `11-message-chat.mjs` — Danh sách hội thoại, lịch sử tin nhắn, gửi tin & đánh dấu đã đọc.

## 2. Cấu hình biến môi trường

Script tự đọc file `.env` ở thư mục gốc và hỗ trợ ghi đè qua biến môi trường:

```env
TEST_GATEWAY_URL=http://localhost:8081
TEST_BUYER_EMAIL=buyer.test@taca.vn
TEST_BUYER_PASSWORD=Taca@123456
TEST_SELLER_EMAIL=seller.test@taca.vn
TEST_SELLER_PASSWORD=Taca@123456
TEST_ADMIN_EMAIL=admin@taca.vn
TEST_ADMIN_PASSWORD=Admin@123456
```

## 3. Cách chạy

```bash
# 1. Chạy toàn bộ 11 service qua API Gateway (mặc định http://localhost:8081/api/v1)
npm run test:api

# 2. Chỉ seed danh mục & 15 sản phẩm đa ngành hàng
npm run seed:products

# 3. Chạy lọc theo từng service cụ thể (theo số thứ tự hoặc tên)
node scripts/run-all.mjs --only=01,03,05

# 4. Chạy từng script độc lập
node scripts/services/03-product-catalog.mjs
node scripts/services/07-cart-order.mjs

# 5. Chạy kiểm tra cấu trúc script không cần bật backend (Dry-run)
npm run test:api:dry
```
