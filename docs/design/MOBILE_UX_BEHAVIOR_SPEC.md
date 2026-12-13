# Taca Buyer Mobile App — UX Behavior & Design Handoff Specification

> Tài liệu đặc tả hành vi tương tác, điều hướng (Back Stack / Deep Link), quy tắc nghiệp vụ và bộ dữ liệu chuẩn tách riêng khỏi mockup UI người dùng theo yêu cầu review (`NAV-02`, `SPEC-01`).
> Áp dụng cho **Taca Buyer Mobile App (`mobile/`)** — React Native + Expo Router + NativeWind v4.

---

## 1. Kiến Trúc Thông Tin & Bottom Navigation Duy Nhất (`NAV-01`)

### 1.1. Cấu trúc 5 Bottom Tabs cố định (áp dụng trên mọi màn gốc)
| Vị trí | Tab Label | Route (Expo Router) | Icon (`lucide-react-native`) | Badge | Giữ Scroll & State khi chuyển Tab? |
| :-: | :--- | :--- | :--- | :--- | :---: |
| 1 | **Trang chủ** | `/(tabs)/index` | `Home` | Không | **Có** (bấm lại tab đang active sẽ cuộn về đầu trang) |
| 2 | **Deals** | `/(tabs)/deals` | `Zap` | Không | **Có** |
| 3 | **Giỏ hàng** | `/(tabs)/cart` | `ShoppingCart` | Tổng số món (badge đỏ `#E11D48`) | **Có** (refetch khi quay lại nếu có mutation) |
| 4 | **Đơn hàng** | `/(tabs)/orders` | `Package` | Số đơn `PENDING_PAYMENT` (nếu > 0) | **Có** (giữ tab trạng thái đang lọc) |
| 5 | **Tài khoản** | `/(tabs)/account` | `User` | Không | **Có** |

### 1.2. Các điểm vào phụ trên Header & Account (không tranh chỗ với Bottom Tab)
- **Tìm kiếm (`/search`):** Mở từ thanh tìm kiếm ghim trên Header `Trang chủ` (và nút kính lúp ở Danh mục/Shop). Không hiển thị Bottom Tab Bar khi đang nhập tìm kiếm; bấm `Hủy` / Back quay về đúng màn trước đó.
- **Tin nhắn (`/messages`):** Mở từ icon `MessageCircle` trên Header `Trang chủ` (có badge số tin chưa đọc khớp với Inbox), hoặc từ nút `Chat với Shop` ở PDP / Shop / Chi tiết đơn.
- **Thông báo (`/notifications`):** Mở từ icon `Bell` trên Header `Trang chủ` (có badge số thông báo chưa đọc khớp với danh sách).
- **Danh mục đầy đủ (`/categories`):** Mở từ mục `Tất cả danh mục` trên `Trang chủ`.

---

## 2. Bảng Quy Chuẩn Điều Hướng Back Stack & Deep Link (`SPEC-01`)

Nút Back trên Header (`‹`) và cử chỉ vuốt / nút Back hệ thống Android phải cho **cùng một kết quả nhất quán**:

| # | Điểm vào (Entry Source) | Màn hiện tại (Current Screen) | Thao tác Back | Đích đến (Destination) | Trạng thái phải bảo toàn (State Retained) |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | Bất kỳ Tab nào (`Deals`, `Cart`, `Orders`, `Account`) | Màn gốc của Tab đó | Android Back | Chuyển về Tab `Trang chủ` (nếu đang ở `Trang chủ`, bấm 2 lần trong 2s mới thoát app) | Scroll position & tab filters của từng tab |
| 2 | `Home` → Thanh tìm kiếm | `/search` | Back / `Hủy` | `/(tabs)/index` | Giữ vị trí cuộn của `Home` |
| 3 | `/search` → Chọn gợi ý / Enter | `/search/results` | Back | `/search` (giữ nguyên keyword đang nhập để sửa nhanh) | Giữ `query`, `recentSearches` |
| 4 | `/search/results` → Mở `Filter Sheet` / `Sort Sheet` | `Filter Sheet` / `Sort Sheet` | Back / Chạm backdrop / `✕` | Đóng Sheet, ở lại `/search/results` | Giữ bộ lọc trước khi bấm `Áp dụng` (chưa apply thì hủy bản nháp) |
| 5 | `/search/results` → Chọn sản phẩm | `/product/[id]` (PDP) | Back | `/search/results` | **Giữ nguyên** `query`, `appliedFilters`, `sort`, `scrollPosition` (`SEARCH-01`) |
| 6 | `PDP` → Bấm Chọn phân loại / Thêm giỏ / Mua ngay | `SKU Bottom Sheet` | Back / `✕` | Đóng Sheet, ở lại `PDP` | **Giữ nguyên** SKU & số lượng người dùng vừa chọn (`PDP-01`) |
| 7 | `PDP` (Guest) → Thêm giỏ / Mua ngay / Yêu thích / Chat | `Auth Gate Bottom Sheet` | Back / `✕` | Đóng Sheet, ở lại `PDP` | **Không mất** SKU đã chọn, query hoặc sản phẩm đang xem (`AUTH-01`) |
| 8 | `Auth Gate` → Đăng nhập thành công | Đóng Sheet / Auth Stack | Tự động | Quay lại màn gọi Auth Gate & tiếp tục đúng tác vụ chờ | Không nhân đôi request Add to Cart / Order |
| 9 | `Cart` → `Checkout` → `VNPAY QR` → **Thanh toán thành công** | `/payment/result` | Back | `/(tabs)/orders` hoặc `/account/order/[id]` | **Dùng `router.replace()` xóa sạch Checkout & VNPAY QR khỏi stack — tuyệt đối không quay lại màn thanh toán đã hoàn tất** |
| 10 | `Checkout` → `VNPAY QR` → User đóng ngang trước khi trả | `/payment/result` (PENDING) | Back / `Xem đơn hàng` | `/account/order/[id]` (có nút `Thanh toán lại VNPAY`) | Giữ nguyên đơn ở trạng thái `PENDING_PAYMENT` |
| 11 | `Order Detail` → `Chat với Shop` | `/messages/[roomId]` | Back | `/account/order/[id]` | Giữ nguyên ngữ cảnh đơn hàng đang xem |
| 12 | Cold Start / Push Notification `taca://order/8719` | `/account/order/8719` | Back | `/(tabs)/orders` (dựng parent stack mặc định) | Không bị thoát app đột ngột khi bấm Back |
| 13 | Cold Start / Deep Link `taca://verify-email?token=...` | `/(auth)/verify-email` | Sau xác minh thành công | `/(tabs)/index` (nếu đã login) hoặc `/(auth)/login` | Xóa màn verify khỏi stack (`router.replace`) |

---

## 3. Bộ Dữ Liệu Demo Chuẩn Hóa Xuyên Suốt (`DATA-01`)

Mọi màn hình thiết kế và prototype phải bám chung một bộ fixture nhất quán:

- **Người mua (Buyer):** `Nguyễn Minh Anh` · `minhanh@taca.vn` · `0909 123 456` · `268 Lý Thường Kiệt, Phường 14, Quận 10, TP. Hồ Chí Minh` (Mặc định).
- **Kịch bản End-to-End 1 — Đơn mua mới & Thanh toán VNPAY (`#ORD-8841`):**
  - Shop 1: `Taca Audio Official` — 1× `Tai nghe Sony WH-1000XM5 ANC` (`Đen nhám · Bản tiêu chuẩn`, tồn kho `18`, giá `6.490.000đ`, giá gốc `7.990.000đ`, `-19%`).
  - Shop 2: `Anker Vietnam Flagship` — 1× `Sạc nhanh Anker Nano 65W GaN II` (`Trắng · 3 cổng USB-C`, giá `890.000đ`, giá gốc `1.150.000đ`, `-23%`).
  - Phép tính thanh toán chuẩn (`CHK-01`):
    - Tạm tính (2 SP): `7.380.000đ`
    - Phí vận chuyển (Giao nhanh): `35.000đ`
    - Voucher vận chuyển `FREESHIP35`: `-35.000đ`
    - Voucher Taca `TACA1212`: `-150.000đ`
    - **Tổng tiết kiệm (2 mã cộng dồn):** `185.000đ`
    - **Tổng thanh toán:** **`7.230.000đ`** (VNPAY · Vietcombank · `Ref: VNP14582910` · Hóa đơn `TC-INV-2026-8841`).
- **Kịch bản 2 — Đơn đang giao & Chat Shop (`#ORD-8719`):**
  - Shop: `Anker Vietnam Flagship` — 1× `Sạc nhanh Anker Nano 65W GaN II` (`890.000đ`, VNPAY đã thanh toán, trạng thái `Đang giao hàng`, Mã vận đơn `TACA992817`, Dự kiến `Hôm nay 14:00–17:00`).
- **Kịch bản 3 — Đơn hoàn thành & Đánh giá (`#ORD-8502`):**
  - Shop: `Keychron Official VN` — 1× `Bàn phím cơ Keychron K2 Pro` (`Brown Switch`, `2.190.000đ`, trạng thái `Hoàn thành`).

---

## 4. Quy Tắc Nghiệp Vụ Các Luồng Trọng Yếu

### 4.1. Voucher Stacking & Calculation (`CHK-01`)
- **Luật cộng dồn:** Người dùng được chọn đồng thời tối đa **1 Voucher giảm giá (Taca Sàn hoặc Shop)** + **1 Voucher vận chuyển (Freeship)**.
- **Trạng thái voucher trong Sheet:**
  1. `Áp dụng được (Đang chọn)` — viền `#0068A0`, nền `#E6F3FA`, checkbox active.
  2. `Áp dụng được (Chưa chọn)` — nền `#FFFFFF`, viền `#E4EAF1`.
  3. `Không đủ điều kiện` — opacity `60%`, disable checkbox, hiển thị rõ lý do (`"Mua thêm 2.620.000đ để dùng mã này"`, `"Đã hết hạn"`, `"Không áp dụng cùng mã khác"`).
- **Tính nhất quán:** Sau khi bấm `Xác nhận`, màn `Checkout` hiển thị **đúng từng dòng**: Tạm tính → Phí vận chuyển gốc → Giảm phí vận chuyển → Giảm giá Voucher → Tổng thanh toán.

### 4.2. Bảo Toàn SKU & Tồn Kho từ PDP → Cart / Buy Now (`PDP-01`)
- Không cho phép thêm giỏ / mua ngay khi chưa chọn đủ nhóm thuộc tính bắt buộc (highlight nhẹ nhóm chưa chọn + thông báo inline).
- SKU có tồn kho `= 0` hiển thị mờ (`opacity 0.5`), nhãn `(Hết hàng)` và không chọn được.
- Stepper số lượng tự chặn khi chạm `max = sku.stock` (hiện toast `"Đã đạt số lượng tối đa trong kho"`).
- `Sticky Buy Bar` luôn đồng bộ đúng `price` và `stock` của tổ hợp SKU đang chọn; đóng SKU Sheet không reset lựa chọn.

### 4.3. Mô Hình Trạng Thái Đơn Hàng & CTA Hợp Lệ (`ORD-01`)

| Trạng thái (`status`) | Nhãn hiển thị | Màu Badge | CTA chính hợp lệ | Cho phép Hủy đơn? |
| :--- | :--- | :--- | :--- | :---: |
| `PENDING_PAYMENT` | Chờ thanh toán | Warning (`#D97706`) | `Thanh toán VNPAY` (+ đếm ngược hết hạn) | **Có** |
| `PENDING_CONFIRMATION` | Chờ xác nhận | Blue (`#0068A0`) | `Xem chi tiết` · `Chat với Shop` | **Có** (hoàn tiền tự động nếu VNPAY) |
| `PROCESSING` | Đang chuẩn bị hàng | Blue (`#0068A0`) | `Xem chi tiết` · `Chat với Shop` | Không (liên hệ Shop) |
| `SHIPPING` | Đang giao hàng | Blue (`#0068A0`) | `Theo dõi vận đơn` · `Đã nhận được hàng` | Không |
| `DELIVERED` / `COMPLETED` | Hoàn thành | Success (`#10A048`) | `Đánh giá` (trong 30 ngày) · `Mua lại` · `Xem hóa đơn` | Không |
| `CANCELLED` | Đã hủy | Neutral (`#64748B`) | `Mua lại` · `Xem chi tiết hủy` | Không |

### 4.4. Auth Gate, Phục Hồi Tác Vụ & Bảo Mật (`AUTH-01`)
- **Pending Action Queue:** Khi Guest bấm `Add to Cart` / `Buy Now` / `Favorite` / `Chat`, lưu 1 object `pendingAction` trong bộ nhớ (không persist ra disk để tránh lặp khi mở lại app sau này).
- Đăng nhập thành công → thực thi `pendingAction` **đúng 1 lần** rồi xóa ngay `pendingAction` (chống nhân đôi).
- Hủy Auth Gate / OTP sai / mất mạng → đóng modal, giữ nguyên màn hình và SKU/query đang xem; báo lỗi inline gần field.
- **Biometric & Token:** Lưu JWT bằng `expo-secure-store`; dữ liệu sinh trắc học không bao giờ rời thiết bị.

### 4.5. Kiến Trúc Tin Nhắn & Bố Cục Khi Mở Bàn Phím (`CHAT-01`, `CHAT-02`)
- **Phân loại hội thoại:** Tách rõ 2 nhóm khớp Backend Taca (`message-chat` service): **Cửa hàng (Shop)** và **Trung tâm Hỗ trợ Taca (CSKH Ticket)** *(không đưa Taca AI vào phạm vi Mobile v1 do Backend chưa triển khai dịch vụ AI)*.
- **Viewport Chat khi bàn phím mở:**
  - Header + Pinned Order Bar giữ cố định ở trên cùng.
  - Danh sách tin nhắn (`FlatList` / `FlashList`) cuộn độc lập trong vùng co giãn (`flex: 1`).
  - Composer + Quick Reply Chips bám sát đỉnh bàn phím (`KeyboardAvoidingView` + safe area bottom khi đóng bàn phím) — không bao giờ che bong bóng tin nhắn cuối.
  - Khi người dùng gửi tin mới → auto-scroll xuống cuối; khi người dùng đang cuộn đọc tin cũ và nhận tin mới → hiển thị nút nhỏ `"Tin nhắn mới ↓"`, không ép giật màn hình.

---

## 5. Ma Trận Trạng Thái Hệ Thống & Form Validation (`FORM-01`, `SYS-01`)

### 5.1. Ma trận trạng thái bắt buộc cho từng Module
| Module | Loading | Empty (CTA cụ thể) | Error / Offline | Permission Denied |
| :--- | :--- | :--- | :--- | :--- |
| **Home / Deals** | Skeleton Banner + 2×2 Card | `"Chưa có chương trình phù hợp"` → `Tải lại` | Banner mất mạng + nút `Thử lại` (giữ cache cũ nếu có) | — |
| **Search / Results** | Skeleton 2×3 Card | `"Không tìm thấy 'xyz'"` → `Xóa bộ lọc` | Error view + `Thử lại` | — |
| **PDP / Reviews** | Skeleton Gallery + Info | `"Chưa có đánh giá nào"` | Error view + `Thử lại` | Camera/Photos bị từ chối → hộp thoại `Mở Cài đặt` |
| **Cart** | Skeleton Shop Group | `"Giỏ hàng đang trống"` → `Khám phá ngay` | Inline alert + `Thử lại` | — |
| **Orders** | Skeleton 3 Order Cards | `"Bạn chưa có đơn hàng nào"` → `Mua sắm ngay` | Error view + `Thử lại` | — |
| **Messages / Notifications** | Skeleton List | `"Chưa có hội thoại / thông báo"` | Error view + `Thử lại` | Push Notification từ chối → banner hướng dẫn `Mở Cài đặt` |
| **Addresses / Wishlist** | Skeleton Cards | `"Chưa có địa chỉ / sản phẩm yêu thích"` → `+ Thêm` / `Khám phá` | Error view + `Thử lại` | — |

### 5.2. Chuẩn Form States (`FORM-01`)
- Mọi trường nhập hỗ trợ đủ 7 trạng thái: `default`, `focused` (viền `#0068A0` 1.5px), `filled`, `invalid` (viền `#E11D48` + icon cảnh báo + text hướng dẫn sửa ngay dưới field — không chỉ dựa vào màu), `disabled`, `submitting` (button hiển thị spinner & chặn double-tap), `success`.
- Khi lỗi server/mạng: **tuyệt đối không xóa dữ liệu người dùng vừa nhập**, tự focus vào field lỗi đầu tiên.

---

## 6. Chuẩn Nội Dung, Responsive & Accessibility (`CONTENT-01`, `RESP-01`, `A11Y-01`)

- **Định dạng tiền tệ:** Thống nhất 100% dùng dấu chấm phân tách hàng nghìn + ký hiệu **`đ`** liền sau (`6.490.000đ`, `-150.000đ`). Không trộn lẫn `₫` và `đ`.
- **Định dạng ngày giờ:** `DD/MM/YYYY` và `HH:mm` (24 giờ), ví dụ `13/12/2026 · 14:42`.
- **Mã đơn & hóa đơn:** `#ORD-8841`, `#ORD-8719`, `TC-INV-2026-8841`.
- **Viewport kiểm thử Responsive:**
  - Nhỏ: `360 × 800` (Android phổ thông)
  - Chuẩn thiết kế: `390 × 844` (iPhone 14/15/16 & Android tiêu chuẩn)
  - Lớn: `430 × 932` (Pro Max / Ultra)
  - Kiểm tra cả trạng thái **bàn phím mở** cho `Login`, `Register`, `Address Form`, `Write Review`, `Chat`.
- **Accessibility (`A11Y-01`):**
  - Vùng chạm thực tế (`hitSlop` hoặc kích thước nút) tối thiểu **`44 × 44pt`** cho mọi nút icon-only (`Back`, `Close ✕`, `Heart`, `Cart`, `Chat`, `Bell`, `Stepper +/-`, `Checkbox`).
  - Độ tương phản chữ/nền đạt tối thiểu **WCAG AA (≥ 4.5:1)**: `#FFFFFF` trên `#0068A0` đạt **6.1:1**, `#0F172A` trên `#FFFFFF` đạt **17.8:1**, `#475569` trên `#F5F7FA` đạt **7.1:1**.
