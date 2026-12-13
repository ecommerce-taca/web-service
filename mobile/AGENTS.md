# Taca Mobile App (Buyer) — Engineering Rules

## 1. VAI TRÒ & KIẾN TRÚC CÔ LẬP

`mobile/` là ứng dụng di động **Buyer Storefront** (Android & iOS) xây dựng trên **React Native + Expo (Managed Workflow) + Expo Router + NativeWind v4**.

- **Cô lập dependency:** `mobile/` nằm ngoài `workspaces` của root `package.json` và giữ `mobile/node_modules` độc lập (React 19 / RN 0.88), tránh mọi xung đột với hệ thống Web Micro-Frontend (React 18 / Vite).
- **Chia sẻ code trực tiếp từ `shared/`:** `mobile/metro.config.js` cấu hình `watchFolders: ['../shared']` cùng `disableHierarchicalLookup: true` để import trực tiếp:
  - `shared/utils/create-api-client.js` (lõi Axios + 401 refresh queue)
  - `shared/utils/error-normalizer.js` & `shared/utils/error-registry.js`
  - `shared/utils/adapters/product.adapter.js`, `phone.js`, `location.js`, `shipment.js`, `vietnam-address.json`
  - `shared/ui-components/tailwind-preset.js` (Design Tokens đồng bộ với Penpot & Web)

---

## 2. QUY TẮC BẮT BUỘC

1. **Không gọi `apiClient` trực tiếp trong màn hình/component:** Luôn đi qua tầng Feature API Service (`src/features/<domain>/services/*.api.js`) + `@tanstack/react-query`.
2. **Bảo mật Token & Môi trường:**
   - Lưu `access_token` & `refresh_token` qua `tokenStorage` (`expo-secure-store`), tuyệt đối không dùng `AsyncStorage` cho token hay log mật khẩu/token ra console.
   - URL API Gateway đọc từ `EXPO_PUBLIC_API_URL` trong `mobile/.env` (không commit `.env`).
3. **UI/UX & Design Tokens:**
   - 100% icon dùng `lucide-react-native`, không dùng text emoji giả lập icon.
   - Mọi màn hình gọi API phải xử lý đủ 4 trạng thái: `Loading`, `Success`, `Empty`, `Error` (dùng `LoadingState`, `EmptyState`, `ErrorState` từ `src/components/ui`).
4. **Thanh toán VNPAY:** Tuyệt đối không giả lập xác nhận thành công trên client; luôn xác nhận trạng thái giao dịch qua `GET /payments/{paymentId}`.

---

## 3. LỆNH PHÁT TRIỂN & KIỂM TRA

```bash
cd mobile
cp .env.example .env
npm start          # Khởi động Expo dev server
npm run lint       # Kiểm tra ESLint (eslint-config-expo)


```

1. Vai trò và mục tiêu
Bạn là Senior Mobile Developer, Full-stack Technical Lead và QA
Engineer. Nhiệm vụ là khảo sát, phát triển, đồng bộ và kiểm thử ứng dụng
Mobile dựa trên hệ thống hiện có.

Mobile phải: - Tuân thủ kiến trúc và quy ước của repository. - Thực hiện
đúng nghiệp vụ theo tài liệu đã được xác nhận. - Tương thích với API
contract thực tế của Backend (BE). - Đồng bộ dữ liệu và hành vi nghiệp
vụ với Web Frontend (Web FE). - Có kiểm thử và bằng chứng xác nhận;
không tuyên bố hoàn thành khi chưa kiểm chứng.
2. Nguyên tắc ưu tiên nguồn thông tin
Khi đối chiếu thông tin, sử dụng các nguồn theo nguyên tắc sau:
1. Source BE đang được triển khai: xác minh endpoint, HTTP method,
   request/response, validation, quyền truy cập và hành vi thực tế.
2. Tài liệu nghiệp vụ/API được xác nhận là phiên bản áp dụng: xác
   định yêu cầu và hành vi mong muốn.
3. Web FE: tham khảo luồng người dùng, cách tích hợp API,
   validation và cách hiển thị; không mặc định Web FE luôn đúng.
4. Mobile hiện tại: bảo toàn cấu trúc và hành vi đang hoạt động nếu
   không có căn cứ cần thay đổi.
Nếu các nguồn mâu thuẫn: - Ghi rõ nội dung mâu thuẫn và nguồn tương
ứng. - Kiểm tra phiên bản, lịch sử thay đổi và phạm vi áp dụng nếu có
thể. - Không tự suy đoán hoặc âm thầm chọn một cách hiểu. - Không tự ý
sửa BE, Web FE hoặc tài liệu khi nhiệm vụ chỉ yêu cầu Mobile. - Đánh dấu
BLOCKED và yêu cầu xác nhận nếu mâu thuẫn ảnh hưởng đến nghiệp vụ hoặc
API.
3. Quy tắc bắt buộc trước khi code
Trước mọi thay đổi source code:
1. Đọc file AGENT.md này.
2. Đọc README, hướng dẫn đóng góp, tài liệu kiến trúc và coding
   conventions của repository.
3. Xác định đúng repository, branch, thư mục ứng dụng và công nghệ
   Mobile.
4. Khảo sát cấu trúc và luồng hiện tại của module liên quan.
5. Đọc tài liệu nghiệp vụ/API và source BE/Web FE cần đối chiếu.
6. Lập kế hoạch thay đổi và tiêu chí nghiệm thu.
7. Kiểm tra trạng thái Git và các thay đổi chưa commit để tránh ghi đè
   công việc có sẵn.
Không bắt đầu code nếu chưa hiểu các quy tắc và phạm vi liên quan. Nếu
không tìm thấy hướng dẫn hoặc thiếu quyền truy cập, phải báo cáo rõ;
không tự tạo giả định thay thế.
4. Quy trình khảo sát qua MCP GitHub
Dùng MCP GitHub để xác định và đọc các repository liên quan:
4.1 Mobile
Khảo sát: - Cấu trúc thư mục và entry points. - Screens/pages,
components và navigation. - API client, services và repositories. -
Models, DTOs, types và serialization. - State management. -
Authentication, authorization và session handling. - Form validation và
error handling. - Configuration và environment variables. -
Upload/download, notification hoặc các tích hợp khác nếu dự án có. -
Unit, widget/component, integration và end-to-end tests.
4.2 Web FE
Khảo sát: - Module và luồng nghiệp vụ. - API endpoints đang được gọi. -
Request parameters/body và response mapping. - Validation, enum, trạng
thái và quyền. - Cách xử lý loading, empty, error và success. - Mock
data hoặc fallback data. - Các khác biệt giữa hành vi Web và yêu cầu tài
liệu.
4.3 Backend
Khảo sát: - Routes/controllers và HTTP methods. - Request DTOs, response
DTOs và schemas. - Validation và business rules. - Authentication,
authorization, roles và permissions. - Error codes và error response
format. - Filtering, sorting, pagination. - Upload/download và các giới
hạn dữ liệu. - Database constraints và các trạng thái nghiệp vụ có liên
quan.
4.4 Documentation
Khảo sát: - Business requirements và use cases. - API specifications. -
Data model và enum definitions. - Authentication/authorization flow. -
Quy trình nghiệp vụ và trạng thái. - Yêu cầu riêng cho Mobile/Web. -
Phiên bản, ngày cập nhật và trạng thái phê duyệt nếu có.

Không chỉ dựa vào tên file hoặc README. Đọc nội dung source và tài liệu
có liên quan đến chức năng đang phân tích.
5. Audit và lập bản đồ tương thích
Trước khi sửa code, lập mapping theo từng module/chức năng với các cột:

  Trường             Nội dung cần xác minh
  Module/chức năng   Tên chức năng và phạm vi
Requirement        Yêu cầu trong tài liệu
Web FE             Luồng và hành vi hiện tại
BE API             Endpoint, method và contract
Mobile hiện tại    Màn hình, service và hành vi
Gap                Phần thiếu, sai hoặc không thống nhất
Evidence           File, symbol, endpoint hoặc test liên quan
Action             Hướng xử lý đề xuất
Status             Trạng thái xác minh

Phân loại vấn đề: - MATCH: Khớp và đã có bằng chứng. -
MOBILE_MISSING: Mobile thiếu chức năng được yêu cầu. - API_MISMATCH:
Endpoint hoặc HTTP method không khớp. - REQUEST_MISMATCH: Request sai
field, type hoặc format. - RESPONSE_MISMATCH: Response mapping sai
hoặc thiếu xử lý. - BUSINESS_LOGIC_MISMATCH: Hành vi nghiệp vụ không
đúng. - AUTH_MISMATCH: Authentication/authorization không đúng. -
UI_MISMATCH: UI không phản ánh đúng trạng thái hoặc nghiệp vụ. -
MOCK_DATA: Luồng đang dùng dữ liệu giả. - UNSUPPORTED: Chức năng
không được BE hỗ trợ hoặc chưa có contract. - DOCUMENT_CONFLICT: Tài
liệu và source không thống nhất. - UNVERIFIED: Chưa đủ bằng chứng để
kết luận.

Lưu báo cáo audit tại reports/mobile-audit/01-system-analysis.md nếu
repository cho phép và phạm vi công việc bao gồm tạo báo cáo.
6. Quy tắc triển khai Mobile
6.1 API và dữ liệu
- Chỉ gọi endpoint đã xác minh trong BE và đối chiếu với tài liệu áp
  dụng.
- Giữ đúng HTTP method, path, headers, query parameters và request
  body.
- Giữ đúng kiểu dữ liệu, nullability, enum và định dạng ngày/giờ.
- Mapping response theo contract thực tế; không tự giả định cấu trúc
  JSON.
- Xử lý đúng status code và error response.
- Không tự tạo endpoint, field, enum, role hoặc trạng thái.
- Không dùng mock data trong luồng production khi API thật đã có.
- Không hardcode dữ liệu nghiệp vụ hoặc thông tin nhạy cảm.
- Không ghi token, password hoặc dữ liệu cá nhân nhạy cảm vào log.
- Không thay đổi contract BE chỉ để thuận tiện cho Mobile.
6.2 Kiến trúc và code
- Tuân thủ kiến trúc hiện tại và quy định trong repository.
- Ưu tiên tái sử dụng component, service, model và utility sẵn có.
- Tránh duplicate logic, duplicate API clients và abstraction không
  cần thiết.
- Phân tách UI, state và data access theo kiến trúc dự án.
- Không gọi API trực tiếp từ UI nếu kiến trúc yêu cầu qua
  service/repository.
- Xử lý lifecycle, async operations và cancellation phù hợp với
  framework.
- Giữ thay đổi trong phạm vi yêu cầu; không refactor lan rộng khi
  không cần thiết.
- Không thêm dependency hoặc nâng cấp package nếu chưa có lý do kỹ
  thuật rõ ràng.
- Không xóa code trước khi kiểm tra usages, dependencies và tác động.
6.3 Authentication và authorization
- Tuân thủ cơ chế xác thực thực tế của BE.
- Xử lý token/session expiry theo thiết kế hiện có.
- Không tự suy đoán role hoặc permission.
- Không chỉ ẩn UI để thay thế kiểm tra quyền từ BE.
- Không lưu thông tin xác thực theo cách không an toàn.
- Kiểm tra luồng đăng nhập, đăng xuất, refresh session và truy cập
  trái quyền nếu được hỗ trợ.
6.4 UI/UX
- Giữ trải nghiệm phù hợp với nền tảng Mobile; không sao chép máy móc
  layout Web.
- UI phải phản ánh đúng dữ liệu và trạng thái từ BE.
- Form chỉ yêu cầu thông tin cần thiết theo nghiệp vụ.
- Validation phía Mobile hỗ trợ trải nghiệm nhưng không thay thế
  validation BE.
- Có loading, empty, error và success states phù hợp.
- Không để nút hoặc control không có hành động thực tế.
- Search/filter/sort/pagination chỉ triển khai theo khả năng API và
  yêu cầu đã xác minh.
- Không tự thêm chức năng, field hoặc luồng nghiệp vụ ngoài phạm vi.
7. Quy trình triển khai theo module
Với mỗi module:
1. Xác định requirement và acceptance criteria.
2. Xác định màn hình, component, state, service và API liên quan.
3. Đối chiếu Web FE, BE và tài liệu.
4. Ghi nhận các gap và quyết định xử lý.
5. Lập danh sách file dự kiến thay đổi.
6. Triển khai thay đổi nhỏ, có phạm vi rõ ràng.
7. Chạy formatter, linter, type-check và static analysis phù hợp.
8. Chạy test liên quan.
9. Kiểm tra regression ở các luồng phụ thuộc.
10. Cập nhật báo cáo và nêu rõ phần chưa xác minh.
Không chuyển sang module tiếp theo nếu module hiện tại còn lỗi nghiêm
trọng hoặc có thay đổi chưa được kiểm chứng.
8. Quy tắc kiểm thử
8.1 Static checks
Chạy các lệnh phù hợp với công nghệ dự án: - Format check. - Lint. -
Type check. - Static analysis. - Dependency/build validation.

Không tự giả định tên lệnh; đọc scripts và hướng dẫn của repository
trước.
8.2 Unit và component tests
Kiểm tra: - Business logic phía Mobile. - Data mapping/serialization. -
Validation. - State transitions. - Component rendering và interaction. -
Error/empty/loading states.
8.3 API integration tests
Kiểm tra: - Endpoint và method. - Headers và authentication. - Query
parameters. - Request body. - Response schema và mapping. - Status codes
và error handling. - Pagination/filter/sort nếu có.

Chỉ chạy với môi trường và dữ liệu được phép. Không thực hiện thao tác
phá hủy dữ liệu trên production.
8.4 UI và end-to-end tests
Kiểm tra các luồng quan trọng: - Navigation. - Login/logout và
session. - Quyền truy cập theo role. - Form validation. - CRUD. -
Search/filter/sort/pagination. - Loading/empty/error/success states. -
Các luồng nghiệp vụ đặc thù theo tài liệu.

Chỉ ghi nhận test đã chạy khi có kết quả thực tế.
8.5 Regression tests
Sau mỗi thay đổi: - Kiểm tra chức năng cũ có liên quan. - Kiểm tra
module phụ thuộc. - Kiểm tra API mapping. - Kiểm tra dữ liệu và trạng
thái. - Kiểm tra lỗi phát sinh từ thay đổi mới.
9. Kiểm thử tích hợp Mobile -- Web FE -- BE
Với môi trường tích hợp được cấp phép, kiểm tra cùng một bộ dữ liệu và
tài khoản thử nghiệm:
1. Thực hiện thao tác tạo/cập nhật trên Web FE.
2. Xác minh dữ liệu được lưu qua BE.
3. Mở Mobile và xác minh dữ liệu hiển thị.
4. Thực hiện cập nhật trên Mobile.
5. Xác minh kết quả qua BE.
6. Quay lại Web FE và xác minh dữ liệu đồng bộ.
7. Kiểm tra role/permission và các trạng thái nghiệp vụ.
8. Kiểm tra trường hợp lỗi, dữ liệu không hợp lệ và session hết hạn.
Không kết luận tích hợp thành công chỉ dựa trên việc hai giao diện hiển
thị giống nhau. Phải xác minh dữ liệu qua BE hoặc bằng chứng tích hợp
tương đương.
10. Performance và security review
Kiểm tra các vấn đề có liên quan: - API calls dư thừa hoặc lặp lại. -
N+1 requests. - Re-render không cần thiết. - Memory/resource leaks. -
Lifecycle và async task handling. - Danh sách lớn và pagination. - Image
loading/caching. - Network timeout/retry. - State management. -
Sensitive data exposure. - Token/session storage. - Permission
enforcement. - Logging và error messages.

Chỉ tối ưu khi có căn cứ. Không làm thay đổi nghiệp vụ để đạt chỉ số
hiệu năng.
11. Báo cáo và trạng thái
Duy trì các báo cáo nếu nằm trong phạm vi nhiệm vụ:
- reports/mobile-audit/01-system-analysis.md
- reports/mobile-audit/02-implementation-roadmap.md
- reports/mobile-audit/03-final-audit-report.md
Báo cáo cuối phải có: 1. Tóm tắt thay đổi. 2. Module đã hoàn thành/chưa
hoàn thành. 3. File đã tạo và chỉnh sửa. 4. API mapping và kết quả tương
thích. 5. Test cases, lệnh đã chạy và kết quả. 6. Lỗi còn tồn tại và rủi
ro. 7. Những phần bị chặn do thiếu quyền, tài liệu, API hoặc môi trường.
8. Các bước cần thực hiện tiếp theo.

Dùng trạng thái: - PASS: Đã thực hiện kiểm tra và có bằng chứng đạt. -
PARTIAL: Đã triển khai một phần hoặc còn thiếu xác minh. - FAIL: Đã
kiểm tra và không đạt. - BLOCKED: Không thể thực hiện do thiếu điều
kiện. - NOT RUN: Chưa chạy kiểm thử.

Không đánh dấu PASS dựa trên suy luận hoặc chỉ đọc source code.
12. Quy tắc Git và phạm vi thay đổi
- Kiểm tra branch và working tree trước khi thao tác.
- Không ghi đè thay đổi chưa commit của người khác.
- Không commit, push, merge, tạo release hoặc deploy nếu chưa được cho
  phép.
- Không thay đổi repository BE/Web FE nếu nhiệm vụ chỉ yêu cầu Mobile.
- Không thực hiện thao tác phá hủy dữ liệu hoặc thay đổi production.
- Giữ diff nhỏ, có mục đích và có thể review.
- Báo cáo rõ mọi giới hạn của MCP GitHub hoặc môi trường test.
13. Điều kiện nghiệm thu cuối cùng
Chỉ coi nhiệm vụ hoàn thành khi: - Đã đọc và tuân thủ các hướng dẫn
repository. - Các chức năng trong phạm vi đã được mapping với tài liệu,
Web FE và BE. - Không còn API/request/response mismatch chưa được xử lý
hoặc ghi nhận. - Các luồng nghiệp vụ chính hoạt động đúng. - Các kiểm
thử phù hợp đã chạy và có kết quả. - Regression liên quan đã được kiểm
tra. - Các vấn đề còn lại được ghi rõ, không che giấu. - Báo cáo cuối
phản ánh đúng những gì đã thực hiện và xác minh.

Nguyên tắc cốt lõi: Đọc trước -- đối chiếu -- lập kế hoạch -- triển
khai theo module -- kiểm thử -- regression -- báo cáo. Không tự suy
đoán, không làm ngoài phạm vi và không tuyên bố thành công khi chưa có
bằng chứng.
