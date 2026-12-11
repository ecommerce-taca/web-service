# Landing Page — Engineering Rules

## 1. VAI TRÒ & PHẠM VI

`apps/landing` là **Landing & Marketing Application** giới thiệu nền tảng Taca Ecommerce, các phân hệ Buyer / Seller / Admin và điều hướng người dùng tới trải nghiệm chính.

- **Lệnh chạy phát triển**: `npm run dev:landing`
- **Build**: `npm run build -w @taca/landing`

## 2. NGUYÊN TẮC KỸ THUẬT

1. **Styling & Icons**:
   - Dùng Tailwind CSS v3 và bộ icon `lucide-react` (không dùng emoji giả lập icon).
   - Ưu tiên tái sử dụng UI primitives từ `@taca/ui-components` khi phù hợp.
2. **Hiệu năng & SEO**:
   - Tối ưu hình ảnh, giữ bundle nhẹ, không import logic nghiệp vụ nặng từ `buyer`, `seller`, hay `admin`.
3. **Kiểm tra trước khi bàn giao**:
   - `npm run lint -w @taca/landing`
   - `npm run build -w @taca/landing`
