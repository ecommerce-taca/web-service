# 10 — Báo cáo kiểm toán UI/UX & Trợ năng (UI/UX & Accessibility Audit)

---

## 1. Tuân thủ quy chuẩn UI/UX Taca (`AGENTS.md`, `apps/seller/AGENTS.md`, `apps/admin/AGENTS.md`)

| Tiêu chí | Seller Inventory (`InventoryPage`, `StockAdjustModal`) | Admin Inventory (`AdminInventoryReconciliationPage`) | Buyer Stock (`ProductPurchase`, `ProductCard`) |
|---|---|---|---|
| **Icon System (`lucide-react` 100%, 0 text emoji)** | ✅ Đạt (`Package`, `AlertTriangle`, `RefreshCw`, `Edit3`, `Search`, `ChevronLeft/Right`, `Lock`, `X`, `AlertCircle`, `PackagePlus/Minus`) | ✅ Đạt (`Boxes`, `ShieldCheck`, `CheckCircle2`, `AlertTriangle`, `RefreshCw`, `ChevronLeft/Right`, `Info`) | ✅ Đạt (`Star`, `Zap`, `Check`) |
| **Tailwind CSS v3 + Design Tokens** | ✅ Sử dụng `rounded-card`, `border-taca-border`, `shadow-brand`, `MetricCard`, `StatusBadge` | ✅ Sử dụng `AdminLayout`, `StepUpMfaModal`, color palette Slate/Blue/Emerald/Amber/Rose chuẩn Admin | ✅ Giữ nguyên `taca-*` tokens |
| **4 Trạng thái UI bắt buộc** | ✅ Loading (skeleton), Success (bảng + phân trang), Empty (gợi ý + nút reset), Error (banner + nút Thử lại) | ✅ 2FA Step-Up Gate + Loading + Error (với Retry) + Empty + Success | ✅ Đã hiển thị `UNKNOWN`, `LOW_STOCK`, `OUT_OF_STOCK`, `IN_STOCK` đúng |
| **PropTypes Validation** | ✅ `StockAdjustModal.propTypes` khai báo đầy đủ | ✅ Page component không nhận prop ngoài | ✅ `ProductPurchase.propTypes` đầy đủ |
| **Accessibility (A11y)** | ✅ `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `aria-label` cho inputs/nút phân trang, `aria-hidden="true"` cho icon trang trí | ✅ `aria-label` cho toàn bộ filter & phân trang, semantic `<table>` headers | ✅ Disabled buttons khi `OUT_OF_STOCK` |
| **Responsive Layout** | ✅ Grid `sm:grid-cols-2 lg:grid-cols-4`, filter `md:grid-cols-3`, `overflow-x-auto` trên bảng | ✅ Grid `sm:grid-cols-2 lg:grid-cols-4`, filter `lg:grid-cols-5`, `overflow-x-auto` | ✅ Responsive stack |

---

## 2. Tính trung thực nghiệp vụ trên UI/UX

- **Seller:**
  - Cột **Đang giữ (Reserved)** chỉ hiển thị đọc, không cho phép sửa trực tiếp (`Inventory` chỉ cho Seller sửa `delta_available`).
  - SKU có trạng thái `DISABLED` hoặc `ARCHIVED` khóa nút điều chỉnh và có tooltip giải thích lý do (`Backend chỉ cho phép điều chỉnh SKU đang ACTIVE`).
  - Các chỉ số tổng hợp trang hiện tại được chú thích rõ phạm vi (`trang này`) bên cạnh `Tổng SKU toàn shop` lấy từ `meta.total`.
- **Admin:**
  - Giao diện thể hiện rõ tính chất **Chỉ đọc (Read-Only)** của `/admin/inventory/reconciliation`, không cung cấp nút sửa số dư trực tiếp để tránh vi phạm thiết kế ledger append-only.
  - Làm nổi bật cột `difference` và badge `MATCHED` / `MISMATCH` giúp vận hành phát hiện ngay SKU lệch sổ cái.
