# `.agents/` — Kiến trúc Agent Engineering cho Taca Ecommerce

Thư mục `.agents/` chuẩn hóa hệ thống **Rules** và **Skills** của đồ án **Taca Ecommerce (Web Monorepo Micro-Frontend + Mobile Expo)** theo các nguyên tắc kỹ thuật từ **Anthropic** (*Building Effective Agents*, *Effective Context Engineering for AI Agents*, *Agent Skills*) và **Antigravity Customization System**.

## Nguyên tắc thiết kế cốt lõi

1. **Progressive Disclosure (Tiết lộ ngữ cảnh theo tầng)**
   - Chỉ `rules/core-invariants.md` được nạp luôn (`always_on`) và giữ cực ngắn để bảo vệ ngân sách context.
   - Các `SKILL.md` chỉ nạp metadata (`name`, `description`) lúc khởi động; nội dung hướng dẫn chỉ nạp khi tác vụ khớp ngữ cảnh; bảng tham chiếu dài được tách riêng vào `references/*.md`.
2. **Contract-Grounded Engineering (Neo vào nguồn chân lý thật)**
   - Mọi tích hợp API phải đối chiếu trực tiếp với mã nguồn Backend (`ecommerce-taca/*`) và tài liệu (`ecommerce-taca/docs`).
   - Cấm tự bịa endpoint, field DTO, hoặc phản hồi thành công giả khi BE trả `404`/`501`.
3. **Deterministic Verification Loops (Vòng lặp tự kiểm chứng bắt buộc)**
   - Mọi thay đổi chỉ được báo hoàn thành sau khi chạy lệnh xác minh thực tế (`npm test`, `npm run lint`, `npm run lint:mobile`, `npm run test:api:dry`, `npm run build:remotes`, `npm run build -w @taca/shell`).
4. **Orchestrator–Worker & Parallel Subagents**
   - Các tác vụ kiểm toán đa dịch vụ hoặc đa màn hình được tách song song theo miền nghiệp vụ thay vì đọc tuần tự làm loãng context chính.

## Cấu trúc thư mục

```text
.agents/
├── README.md
├── rules/
│   ├── core-invariants.md           # (always_on) Bất biến kỹ thuật toàn hệ thống
│   └── be-contract-grounding.md     # (model_decision) Đối chiếu BE contract & state machine
└── skills/
    ├── taca-api-integration/        # Tích hợp 12 microservices qua API Gateway (/api/v1)
    ├── taca-microfrontend-dev/      # Phát triển & build Monorepo Module Federation
    ├── taca-mobile-dev/             # Phát triển & chuẩn UX ứng dụng Mobile Expo
    ├── taca-api-functional-test/    # Vận hành bộ script seed & test 12 services (scripts/)
    └── taca-preprod-audit/          # Quy trình QA/Audit toàn diện BE ↔ FE trước khi go-live
```
