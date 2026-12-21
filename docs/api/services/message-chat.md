# Messaging & Realtime Chat Service API Specification

> **Dịch vụ Upstream:** `message-service` (NestJS 11, Port nội bộ `8089`, qua API Gateway cổng `8090`)  
> **Prefix Gateway:** `/api/v1/conversations/**`, `/api/v1/messages/**`, `/api/v1/attachments/**`, `/ws/messages`  
> **Nguồn chân lý:** `ecommerce-taca/message-service` (nhánh `develop`, `specs/openapi.yaml`, `specs/ws-events.json`)

---

## 1. Kết Nối WebSocket Realtime (`/ws/messages`)

- **Protocol:** `ws://` (local) / `wss://` (production) qua API Gateway (`/ws/messages`)
- **Handshake Header:**
  ```http
  Sec-WebSocket-Protocol: bearer, <JWT_ACCESS_TOKEN>
  ```
- **Giới hạn hệ thống:** Tối đa `10` kết nối/user tại Gateway, `60` events/phút, idle timeout `30` phút (client gửi `ping` định kỳ).
- **Khung dữ liệu JSON:** `{ "event": "<event_name>", "data": { ... } }`
- **Danh sách sự kiện chuẩn BE:**
  - `ping` ↔ `pong`: Heartbeat giữ kết nối.
  - `conversation.join` / `conversation.leave` → `conversation.left`: Tham gia / rời phòng hội thoại (`{ conversation_id }`).
  - `message.send` → `message.ack`: Gửi tin nhắn qua WS (`{ conversation_id, idempotency_key?, client_message_id?, body?, attachment_ids? }`).
  - `message.created`: Server broadcast tin nhắn mới tới phòng.
  - `conversation.updated`: Server broadcast tới toàn bộ kết nối của participant & `shopScope` (`broadcastToUsersAndShop`) khi có tin nhắn mới ở bất kỳ phòng nào — dùng để cập nhật realtime `unread_count`, `last_message_preview` và hội thoại mới kể cả khi chưa join phòng.
  - `message.edited`: Server broadcast khi có người chỉnh sửa tin nhắn trong phòng.
  - `message.deleted`: Server broadcast khi có người thu hồi (xóa mềm) tin nhắn trong phòng.
  - `message.ack` (client: `{ conversation_id, delivered_sequence }`) → `message.delivered`.
  - `message.read`: Đánh dấu đã đọc (`{ conversation_id, last_read_sequence }`). Lưu ý: BE echo frame về lại chính socket gửi, client cần bỏ qua khi `data.user_id === currentUserId`.
  - `message.typing`: Báo đang nhập (`{ conversation_id, is_typing }`).
  - `conversation.sync`: Đồng bộ lại tin nhắn bỏ lỡ sau khi reconnect (`{ conversation_id, after_sequence?, limit? }`).
  - `error`: Lỗi nghiệp vụ `{ code, message, details, trace_id }`.

---

## 2. Danh sách 10 REST Endpoints (Strict DTO — `forbidNonWhitelisted: true`)

| # | Method & Path (`/api/v1`) | Request / Query chuẩn BE | Mô tả |
| :-: | :--- | :--- | :--- |
| 1 | `GET /conversations` | Query: `status?` (`ACTIVE\|ARCHIVED\|CLOSED\|BLOCKED`), `type?` (`BUYER_SELLER\|SUPPORT\|ORDER_CONTEXT`), `q?` (`<= 100` ký tự), `page=1`, `size=20` (max `100`) | Danh sách hội thoại kèm `unread_count` & `last_message`, hỗ trợ tìm kiếm server-side `q` |
| 2 | `POST /conversations` | Header `Idempotency-Key?`. Body: `{ type, participant_user_ids[], shop_id?, shop_name?, context_type?, context_id?, context_label? }` | Tạo mới (`201`) hoặc trả về (`200`) hội thoại deterministic |
| 3 | `GET /conversations/{conversationId}` | Path `conversationId` | Chi tiết 1 hội thoại |
| 4 | `GET /conversations/{conversationId}/messages` | Query: `after_sequence?`, `before_sequence?`, `limit=50` (max `100`) | Lịch sử tin nhắn phân trang theo `sequence` |
| 5 | `POST /conversations/{conversationId}/messages` | Header `Idempotency-Key` (bắt buộc). Body: `{ client_message_id?, body?, attachment_ids? }` (`body <= 5000` ký tự, tối đa `6` tệp đính kèm) | Gửi tin nhắn mới (`201` / `200` idempotent) |
| 6 | `PATCH /messages/{messageId}` | Body: `{ version, body?, attachment_ids? }` | Sửa tin nhắn trong cửa sổ **15 phút** (Optimistic Lock) |
| 7 | `DELETE /messages/{messageId}` | Body: `{ version }` | Thu hồi / xóa mềm tin nhắn (Optimistic Lock) |
| 8 | `PATCH /conversations/{conversationId}/read` | Body: `{ last_read_sequence?, delivered_sequence? }` | Cập nhật con trỏ đã nhận / đã đọc tăng dần |
| 9 | `POST /conversations/{conversationId}/attachments/upload-url` | Body: `{ content_type, size_bytes, sha256 }` (JPG/PNG/WEBP/GIF/PDF/TXT, <= 20MB, SHA-256 64-hex); phân quyền qua `canWriteConversation` (hỗ trợ `shopScope`) | Cấp presigned `PUT` URL tải tệp đính kèm |
| 10 | `POST /attachments/{attachmentId}/complete` | Body: `{ object_key, sha256 }` | Xác nhận tải xong; BE kiểm tra size, MIME & magic bytes |
