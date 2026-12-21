# API Spec (Frontend Reference) — Inventory Service

> **Chuẩn nguồn:** `ecommerce-taca/inventory-services` (`develop@53f92c9`) & `ecommerce-taca/docs/inventory-docs` (`main@ff3f1db`)  
> **Gateway Base Path:** `/api/v1` (mọi request từ Frontend đi qua `shared/utils/api-client.js`)

---

## 1. Seller Inventory

### 1.1 `GET /api/v1/seller/inventory`
- **Auth / Role:** `SELLER` hoặc `SELLER_STAFF` + `X-User-Shop-Scope` (Gateway tự inject từ JWT).
- **Query Params:**
  - `sku_id` (`UUID`, optional)
  - `product_id` (`UUID`, optional)
  - `status` (`ACTIVE | DISABLED | ARCHIVED`, optional)
  - `page` (`integer >= 1`, default `1`)
  - `size` (`integer 1..100`, default `20`)
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "sku_id": "01912f33-...",
        "product_id": "01912f31-...",
        "seller_sku": "AC-COTTON-01",
        "available_qty": 42,
        "reserved_qty": 5,
        "status": "ACTIVE",
        "low_stock": false,
        "version": 12,
        "updated_at": "2026-08-30T09:00:00Z"
      }
    ],
    "meta": {
      "request_id": "req-01912fb5",
      "page": 1,
      "size": 20,
      "total": 84,
      "total_pages": 5
    }
  }
  ```

### 1.2 `PATCH /api/v1/seller/inventory/{skuId}/adjust`
- **Auth / Role:** `SELLER` hoặc `SELLER_STAFF` + `X-User-Shop-Scope`.
- **Headers:** `Idempotency-Key` (bắt buộc).
- **Request Body:**
  ```json
  {
    "delta_available": 10,
    "reason": "Nhập thêm hàng",
    "version": 4
  }
  ```
  - `delta_available`: số nguyên khác `0` (cho phép âm nhưng `available_qty + delta_available` phải trong `[0, 999999999]`).
  - `reason`: chuỗi không rỗng, tối đa `255` ký tự.
  - `version`: số nguyên `>= 1` cho optimistic locking.
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "sku_id": "01912f33-...",
      "available_qty": 52,
      "reserved_qty": 5,
      "version": 5
    },
    "meta": { "request_id": "req-01912fa4" }
  }
  ```

---

## 2. Admin Inventory Reconciliation (Read-Only)

### 2.1 `GET /api/v1/admin/inventory/reconciliation`
- **Auth / Role:** `ADMIN` hoặc `SUPER_ADMIN` + `X-MFA-Step-Up` (2FA Step-Up) + permission `inventory.reconciliation.read`.
- **Query Params:** `sku_id?` (`UUID`), `shop_id?` (`UUID`), `from?` (ISO-8601), `to?` (ISO-8601), `status?` (`MATCHED | MISMATCH`), `page` (`>=1`), `size` (`1..100`).
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "sku_id": "01912f33-...",
        "shop_id": "01912f31-...",
        "balance": { "available_qty": 42, "reserved_qty": 5 },
        "movement_sum": { "delta_available": 42, "delta_reserved": 5 },
        "active_reservations": 2,
        "difference": 0,
        "reconciliation_status": "MATCHED",
        "as_of": "2026-08-30T09:00:00Z"
      }
    ],
    "meta": {
      "request_id": "req-01912fb6",
      "page": 1,
      "size": 20,
      "total": 3,
      "total_pages": 1
    }
  }
  ```

---

## 3. Internal Endpoints (Không gọi trực tiếp từ FE)
- `GET /internal/inventory/availability` (`cart-service`, `checkout-service`)
- `POST /internal/inventory/reservations` (`checkout-service`)
- `GET /internal/inventory/reservations/{reservationId}` (`order-service` — đối soát trạng thái sau timeout/TTL)
- `POST /internal/inventory/reservations/{reservationId}/commit` (`order-service`)
- `POST /internal/inventory/reservations/{reservationId}/release` (`checkout-service`, `order-service`)
