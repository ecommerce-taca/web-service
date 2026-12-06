# 01 — Repository Discovery & Baseline Versions

> **Dự án:** TACA Ecommerce — Inventory Service Full Integration, Documentation Compliance & Frontend Cleanup  
> **Thời điểm audit:** 2026-12-06  
> **Nguyên tắc chuẩn nguồn:** Thực tế Backend implementation (`inventory-services`) & Tài liệu chính thức (`ecommerce-taca/docs`). Không sửa Backend.

---

## 1. Phiên bản Source Code & Tài liệu tham chiếu

| Thành phần | Repository | Branch | Commit SHA | Ghi chú phiên bản |
| :--- | :--- | :--- | :--- | :--- |
| **Inventory Backend** | `https://github.com/ecommerce-taca/inventory-services` | `develop` | `1e6ee2197945e8e558f7d9088bbf9222ace6aad2` | `fix(test): isolate seeded overdue reservation in ExpiryJobIntegrationTest for order-independent CI` (2026-12-01) |
| **Official Docs** | `https://github.com/ecommerce-taca/docs` | `main` | `ff3f1db4ad8c2d8f5c836d59c14758f6c8c778f6` | `docs(catalog,auth-user): document BUG-057 read URL signing and BUG-058 internal snapshot & versioned events (#71)` (2026-11-30) |
| **Frontend Monorepo** | `https://github.com/ecommerce-taca/web-service` (Workspace `d:\di_hoc\taca_ecommerce`) | `develop` | `340ca8edfccddfb7cc1b71c4ce18ca69703a2ff3` | Baseline sạch trên `develop` trước khi thực hiện tích hợp Inventory |

---

## 2. Cấu trúc Inventory Backend (`ecommerce-taca/inventory-services`)

Inventory Service được xây dựng bằng **Spring Boot** (Java), sử dụng **MySQL 8.4** (JDBC / Spring Data), **Liquibase** cho database migrations và **Kafka** cho event-driven outbox & consumer:

- **Entry point:** `src/main/java/com/taca/inventory/InventoryApplication.java`
- **Cấu hình:** `src/main/resources/application.yaml` (port `${SERVER_PORT:8080}`, `inventory.low-stock-threshold: 5`, `inventory.expiry.*`, `inventory.outbox.*`, `inventory.kafka.topics.*`)
- **Migrations:** `src/main/resources/db/changelog/db.changelog-master.yaml` và thư mục `src/main/resources/db/changelog/changes/` (`000-baseline.yaml` .. `008-create-inventory-audits.yaml` + các changeset bổ sung)
- **Domain Packages (`src/main/java/com/taca/inventory/`):**
  - `adjustment/`: `SellerInventoryController.java`, `AdminInventoryController.java`, `SellerInventoryQueryService.java`, `AdjustmentService.java`, `ReconciliationService.java`, `ReconciliationRepository.java`, DTOs (`SellerInventoryItemResponse`, `AdjustInventoryRequest`, `AdjustInventoryResponse`, `ReconciliationItemResponse`, `PagedResult`)
  - `balance/`: `BalanceService.java`, `BalanceRepository.java`, `InventoryBalance.java`, `InventoryItemStatus.java`
  - `reservation/`: `InventoryController.java`, `ReservationService.java`, `ReservationRepository.java`, `ExpiryJob.java`, `OrderCancelledConsumer.java`
  - `skuprojection/`: `ProductSkuEventConsumer.java`
  - `movement/`: `MovementService.java`, `MovementReason.java`, `StockAdjustmentSource.java`
  - `outbox/`: `OutboxEventType.java`
  - `security/`: `AuthorizationPolicy.java`, `ActorContextFilter.java`
  - `common/error/`: `ErrorCode.java`, `GlobalExceptionHandler.java`
  - `observability/`: `HealthController.java`
- **Integration & Unit Tests (`src/test/java/com/taca/inventory/`):** `SellerInventoryIntegrationTest.java`, `AdminReconciliationIntegrationTest.java`, `AdjustmentServiceTest.java`, `ReconciliationServiceTest.java`, cùng các test thuộc `balance`, `reservation`, `skuprojection`, `security`, `observability`.

---

## 3. Tài liệu chính thức liên quan trong `ecommerce-taca/docs`

| Tài liệu | Đường dẫn trong `ecommerce-taca/docs` | Nội dung chính |
| :--- | :--- | :--- |
| **Inventory API Spec** | `inventory-docs/docs/api/inventory.md` | Đặc tả 9 endpoint (`/internal/inventory/*`, `/seller/inventory`, `/seller/inventory/{skuId}/adjust`, `/admin/inventory/reconciliation`, `/health/*`), auth, error codes |
| **Inventory LLD** | `inventory-docs/docs/lld/inventory.md` | Kiến trúc nội bộ, concurrency/optimistic lock, outbox, Kafka consumer |
| **Inventory DB** | `inventory-docs/docs/db/inventory.md` | Schema 6 bảng (`inventory_items`, `stock_reservations`, `stock_reservation_items`, `stock_movements`, `idempotency_keys`, `outbox_events`, `inventory_audits`), constraints |
| **Inventory Test Plan** | `inventory-docs/docs/test/inventory.md` | Test matrix `I-API-01` .. `I-API-15`, `I-INT-01` .. `I-INT-05` |
| **API Gateway Spec & LLD** | `api-gateway-docs/docs/api/api-gateway.md`, `api-gateway-docs/docs/lld/api-gateway.md` | Route registry `/api/v1/seller/inventory/**`, `/api/v1/admin/inventory/**`, `strip_path = false`, `X-MFA-Step-Up` check |
| **Product Catalog API** | `product-catalog-docs/docs/api/product-catalog.md` | `stock_display` read-only projection (`status`, `available_qty_snapshot`, `as_of`), Product không trừ stock |
| **Contract Matrix** | `CONTRACT-MATRIX.md` | Chuẩn hóa error envelope, actor headers, cross-service REST & Kafka contracts |

---

## 4. Phạm vi Frontend Monorepo (`d:\di_hoc\taca_ecommerce`)

| Ứng dụng / Package | Vai trò với Inventory | File liên quan trực tiếp / gián tiếp |
| :--- | :--- | :--- |
| **`apps/seller`** (`@taca/seller`, Port 5175, `/seller/*`) | Quản lý tồn kho khả dụng SKU (`GET /seller/inventory`, `PATCH /seller/inventory/{skuId}/adjust`) | `src/features/inventory/services/seller-inventory.api.js`, `pages/InventoryPage.jsx`, `components/StockAdjustModal.jsx`, `src/app/App.jsx`, `src/components/layout/SellerNav.jsx`, `src/features/products/pages/ProductsPage.jsx`, `components/ProductEditorModal.jsx`, `src/features/dashboard/pages/DashboardPage.jsx` |
| **`apps/admin`** (`@taca/admin`, Port 5176, `/admin/*`) | Đối soát số dư tồn kho & sổ cái (`GET /admin/inventory/reconciliation` với 2FA Step-Up) | Hiện **CHƯA CÓ** feature `inventory`; chỉ có `AdminSidebar.jsx`, `App.jsx`, `StepUpMfaModal.jsx`, `AdminProductsPage` / `ProductDetailModal.jsx` (hiển thị `stock_display`) |
| **`apps/buyer`** (`@taca/buyer`, Port 5174, `/*`) | Chỉ hiển thị `stock_display` từ Product Catalog / `availability_status` từ Cart / lỗi checkout từ Checkout-Order; **KHÔNG** gọi Inventory API | `features/products/components/ProductPurchase.jsx`, `ProductCard.jsx`, `services/product.api.js`, `features/cart/pages/CartPage.jsx`, `services/cart.api.js`, `features/checkout/pages/CheckoutPage.jsx` |
| **`shared/`** | HTTP Client (`baseURL: '/api/v1'`, unwrap `response.data`), Design System | `shared/utils/api-client.js`, `shared/ui-components/` |
| **`docs/` (Local FE)** | Tài liệu API nội bộ FE cũ | `docs/api/services/inventory.md` |
