---
name: taca-microfrontend-dev
description: >-
  Hướng dẫn phát triển và kiểm thử kiến trúc Monorepo Micro-Frontend (Module Federation) của Taca Ecommerce gồm Shell (5173), Buyer (5174), Seller (5175), Admin (5176), Landing và @taca/ui-components. Kích hoạt khi thêm tính năng mới, sửa UI dùng chung, cấu hình remote/host hoặc kiểm tra build/lint toàn dự án.
---

# Taca Micro-Frontend Development Skill

## 1. Bản đồ Workspaces & Cổng mặc định

| Workspace | Package | Cổng Dev/Preview | Route qua Shell |
| :--- | :--- | :--- | :--- |
| `apps/shell` | `@taca/shell` | `5173` (Host) | `/` |
| `apps/buyer` | `@taca/buyer` | `5174` (Remote) | `/*` |
| `apps/seller` | `@taca/seller` | `5175` (Remote) | `/seller/*` |
| `apps/admin` | `@taca/admin` | `5176` (Remote) | `/admin/*` |
| `apps/landing` | `@taca/landing` | Vite dev | Standalone |
| `shared/ui-components` | `@taca/ui-components` | Package | Shared Primitives |

## 2. Quy tắc kiến trúc bắt buộc

1. **Shell giữ Zero Business Logic**: Mọi remote khi load qua `lazy()` trong Shell phải được bọc bởi `<Suspense>` và `<RemoteErrorBoundary>`.
2. **Design System & Icons**:
   - Dùng Tailwind CSS v3 + tokens hệ thống.
   - 100% icon dùng `lucide-react`; tuyệt đối không dùng emoji giả lập icon UI.
   - Các UI primitives (`Button`, `Input`, `Modal`, `Badge`, `ErrorBoundary`) tái sử dụng từ `@taca/ui-components` và phải khai báo đầy đủ `PropTypes`.
3. **Đa ngành hàng trong UI**:
   - Mọi gợi ý/preset trong luồng tạo sản phẩm hoặc danh mục không được chỉ bó hẹp vào đồ điện tử; phải hỗ trợ đa ngành hàng (Thời trang, Mỹ phẩm, Gia dụng, Sách, Thể thao, Thực phẩm, Điện tử).

## 3. Quy trình kiểm tra bắt buộc (DoD)

```bash
npm run lint
npm test
npm run build:remotes
npm run build -w @taca/shell
```
