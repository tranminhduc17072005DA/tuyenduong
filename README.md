# TDC-QR-Events

Hệ thống **check-in** sự kiện bằng **QR code** kết hợp **GPS** cho Đoàn Thanh niên và Hội Sinh viên trường Cao đẳng Công nghệ Thủ Đức. Sinh viên quét QR tại sự kiện để check-in và check-out, cán bộ Đoàn - Hội duyệt lượt tham gia, tổng hợp điểm rèn luyện và quản lý hoạt động trên cùng một web app.

![TDC](picture/cum3logo.png)

## Vì sao mình làm web này

Ở các sự kiện của Đoàn - Hội, việc điểm danh thường làm bằng danh sách giấy hoặc form rồi gom lại bằng Excel. Cách này có mấy vấn đề:

- **Chậm và tốn công.** Sự kiện đông người thì xếp hàng ký tên rất lâu, sau đó còn phải nhập lại dữ liệu và đối chiếu bằng tay.
- **Dễ điểm danh hộ.** Giấy hay form đều không kiểm tra được người đó có thật sự có mặt hay không.
- **Khó tổng hợp.** Điểm rèn luyện của mỗi sinh viên nằm rải rác ở nhiều file, nhiều đơn vị, rất dễ sai sót hoặc trùng lặp.
- **Khó truy vết.** Khi sinh viên khiếu nại, khó biết ai đã sửa gì, lúc nào.

Mình làm hệ thống này để giải quyết các vấn đề đó: điểm danh nhanh bằng điện thoại, có lớp kiểm tra để hạn chế gian lận, dữ liệu tập trung một chỗ, và mọi thao tác duyệt, sửa, chốt điểm đều có **audit log**.

Ngoài việc điểm danh, mình muốn hệ thống giúp cán bộ Đoàn - Hội quản lý cả vòng đời của một hoạt động: tạo sự kiện, mở check-in, duyệt, chốt điểm, xử lý khiếu nại, đến báo cáo cuối năm.

## Hệ thống làm được gì

**Với sinh viên**
- Quét QR của sự kiện, điền thông tin, xác nhận vị trí GPS và nhận vé check-in. Không cần tạo tài khoản.
- Check-out khi rời sự kiện, xem lại lịch sử tham gia, tự sửa thông tin khi nhập sai.
- Gửi khiếu nại nếu điểm danh bị sai.
- Nộp hồ sơ tuyên dương, bổ sung minh chứng và tra cứu trạng thái bằng mã truy cập.

**Với cán bộ Đoàn - Hội**
- Tạo, sửa, nhân bản, hủy và lưu trữ sự kiện; mở hoặc đóng check-in; xuất QR ra PNG hoặc PDF.
- Duyệt từng lượt hoặc duyệt hàng loạt, chốt sự kiện và cộng điểm rèn luyện, mở khóa khi cần sửa.
- Quản lý hồ sơ sinh viên, gộp hồ sơ trùng MSSV, xử lý khiếu nại.
- Quản lý đợt tuyên dương, hồ sơ/tiêu chí và xét duyệt theo khoa; quản lý mẫu vinh danh.
- Quản lý hoạt động theo năm học, lĩnh vực, quy trình duyệt, đánh giá và khen thưởng, kèm thống kê và báo cáo xuất Excel.
- Xem dashboard tổng quan và nhắc việc.

**Với quản trị hệ thống**
- Phân quyền theo đơn vị (Đoàn trường và các khoa), quản lý tài khoản và cấu hình.
- Xem audit log của mọi thao tác quan trọng.

## Các lớp chống gian lận

Điểm danh bằng QR dễ bị chia sẻ cho người không có mặt, nên hệ thống có nhiều lớp kiểm tra:

- **Device ID:** mỗi thiết bị được nhận diện để phát hiện một máy điểm danh cho nhiều người.
- **GPS:** đối chiếu vị trí khi check-in với địa điểm của sự kiện.
- **Mã 4 số** ở mức "Chặt", đổi liên tục và hiển thị tại sự kiện, để người không có mặt không có mã.
- **Rate limit** và **idempotency** để chống spam và chống gửi trùng khi mạng chập chờn.
- **Flagging** chạy nền: các lượt đáng ngờ được gắn cờ để cán bộ xem lại, thay vì tự động từ chối oan sinh viên.
- **Data retention:** dữ liệu vị trí quá hạn lưu trữ được tự động ẩn danh hóa để bảo vệ quyền riêng tư.
- Ảnh minh chứng tuyên dương được lưu trong MySQL và tự xóa sau thời hạn cấu hình (mặc định 24 tháng); ảnh chân dung hồ sơ không bị xóa bởi chính sách này.

## Tech stack

| Thành phần | Công nghệ |
|---|---|
| Backend | NestJS (TypeScript) |
| Frontend | React + Vite (TypeScript) |
| Database | MySQL 8.4 |
| Container | Docker, Docker Compose |
| Reverse proxy | nginx (HTTPS) |
| CI | GitHub Actions: lint, typecheck, test, build, `npm audit`, gitleaks, Trivy |
| Testing | Vitest, e2e test trên database thật, k6 cho load test |
| Dependency updates | Dependabot |

```
Sinh viên / Quản trị --https--> nginx --/api--> backend (NestJS) --> MySQL
                                   \-- static files của frontend (apps/web/dist)
```

## Trạng thái dự án

Hệ thống đã được triển khai và sử dụng thật. Tiến độ chi tiết từng giai đoạn nằm trong [docs/nhat-ky](docs/nhat-ky).

Chưa có: import dữ liệu từ Excel, xuất PDF theo mẫu, báo cáo theo đơn vị.

## Chạy ở môi trường development

Yêu cầu Node 22 và MySQL 8.4 (hoặc MariaDB 10.11 để thử nhanh).

```bash
npm install
cp .env.example apps/api/.env
# Điền DB_PASSWORD, JWT_ACCESS_SECRET, DEVICE_SECRET.
# Mỗi secret tạo bằng: openssl rand -base64 48 (hai secret phải khác nhau).
# PUBLIC_BASE_URL là base URL của trang check-in, được in vào QR (production bắt buộc https).

npm run build
npm run -w apps/api migration:run        # tạo bảng, seed Đoàn trường, các khoa, cấu hình mặc định
npm run -w apps/api create-admin -- --email ten@tdc.edu.vn --name "Họ tên"
npm run -w apps/api start:dev            # API: http://localhost:3000/api/healthz
npm run -w apps/web dev                  # Web: http://localhost:5173
```

Hoặc dùng Docker: `cp .env.example .env`, điền giá trị, rồi `docker compose up --build`.

Test trên điện thoại cần HTTPS để lấy GPS: chạy tunnel tới cổng 5173 và đặt `PUBLIC_BASE_URL` là địa chỉ tunnel.

## Testing

```bash
npm run lint
npm run -w apps/api typecheck
npm test            # cần MySQL; nếu dùng container cổng 3307: TEST_DB_PORT=3307 npm test
npm run test:web
```

E2e test dùng database riêng `tdc_qr_test`, mỗi test xóa sạch và chạy lại migration, nên **đừng trỏ vào database có dữ liệu thật**.

Load test bằng k6: xem [loadtest/README.md](loadtest/README.md).

## Cấu trúc thư mục

```
apps/api/src
  auth/         login, refresh token rotation, đổi mật khẩu
  users/        tài khoản quản trị
  units/        Đoàn trường và các khoa
  events/       sự kiện, vòng đời, QR token, xuất PNG/PDF, mã 4 số
  public/       check-in công khai, device ID, worker gắn cờ
  attendances/  duyệt lượt, chốt sự kiện, cộng điểm rèn luyện
  appeals/      khiếu nại
  students/     hồ sơ và gộp MSSV
  reports/      báo cáo và xuất Excel
  activities/   năm học, lĩnh vực, hồ sơ hoạt động, thống kê, thông báo
  honors/       hồ sơ, tiêu chí, xét duyệt và minh chứng tuyên dương
  honor-templates/ mẫu vinh danh và tệp nền
  retention/    tự xóa dữ liệu vị trí và minh chứng quá hạn
  dashboard/    tổng quan và nhắc việc
  settings/     cấu hình hệ thống
  audit/        audit log (chỉ đọc)
  common/       global guard, kiểm tra phạm vi đơn vị, error handling, pagination
  database/     data source và migration
  cli/          create-admin
apps/web        frontend React (Vite)
deploy/         cấu hình nginx, backup
loadtest/       kịch bản k6
docs/           nhật ký từng giai đoạn, hướng dẫn deploy
```

## Deploy

Xem [docs/trien-khai.md](docs/trien-khai.md): nginx, HTTPS, biến môi trường, backup và restore, checklist trước khi chạy production.
