---
name: taca-api-functional-test
description: >-
  Hướng dẫn vận hành, bảo trì và mở rộng bộ script seed dữ liệu đa ngành hàng và test chức năng 11 microservices qua API Gateway trong thư mục scripts/. Kích hoạt khi người dùng yêu cầu chạy test:api, seed dữ liệu sản phẩm/danh mục hoặc thêm test cho endpoint mới.
---

# Taca API Functional Test & Seed Skill

## 1. Cấu trúc bộ script

- `scripts/run-all.mjs`: Chạy tuần tự 11 service (`01-auth-user` đến `11-message-chat`) và xuất báo cáo `PASS / SKIP / FAIL`.
- `scripts/data/categories.mjs` & `scripts/data/products.mjs`: Bộ dữ liệu đa ngành hàng (7 danh mục, 15 SPU + ma trận SKU).
- `scripts/lib/`: `config.mjs` (đọc `.env`), `client.mjs` (HTTP client chuẩn Gateway), `auth-helper.mjs`, `assert.mjs`.
- `scripts/services/*.mjs`: Từng script độc lập cho mỗi service.

## 2. Các lệnh thường dùng

```bash
# Chạy toàn bộ 11 services qua API Gateway (mặc định http://localhost:8081/api/v1)
npm run test:api

# Kiểm tra luồng & payload không cần bật backend
npm run test:api:dry

# Chỉ seed 7 danh mục & 15 sản phẩm đa ngành hàng
npm run seed:products

# Chạy lọc theo service
node scripts/run-all.mjs --only=01,03,05
```

## 3. Quy tắc bảo trì

- Chế độ `--dry-run` **không được** ghi token giả vào `scripts/.state.json`.
- Khi thêm service hoặc endpoint mới vào `apps/*/src/**/services/*.api.js`, bổ sung test case tương ứng vào `scripts/services/` để giữ độ phủ 100%.
- Tài liệu chi tiết xem tại [scripts/README.md](../../scripts/README.md).
