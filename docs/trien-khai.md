# Hướng dẫn triển khai

Dành cho người quản trị máy chủ của nhà trường. Mô hình đề xuất: **một máy chủ Linux** chạy nginx (HTTPS) + backend (Docker) + MySQL 8.4. Có thể thay MySQL bằng dịch vụ CSDL do trường thuê (RDS…), khi đó chỉ đổi `DB_HOST` và bật `DB_SSL=true`.

```
Sinh viên / Quản trị ──https──▶ nginx ──/api──▶ backend (127.0.0.1:3000) ──▶ MySQL
                                  └── tệp tĩnh giao diện (apps/web/dist)
```

> Phần "Đã kiểm chứng" ở cuối nói rõ cái gì đã chạy thử thật và cái gì **chưa**. Hãy đọc trước khi đưa vào dùng.

## 1. Chuẩn bị

- Tên miền riêng (ví dụ `diemdanh.tdc.edu.vn`) và chứng chỉ HTTPS (Let's Encrypt hoặc của trường). **Bắt buộc HTTPS**: điện thoại chỉ cho phép lấy vị trí GPS trên trang HTTPS, và backend từ chối `PUBLIC_BASE_URL` không phải `https` ở chế độ production.
- Máy chủ có Docker, nginx, Node 22 (chỉ cần để dựng giao diện; có thể dựng ở máy khác rồi chép `dist` lên).

## 2. Biến môi trường

Sao `.env.example` thành `.env` (không commit). Các giá trị production:

| Biến | Giá trị |
|---|---|
| `NODE_ENV` | `production` |
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | thông tin CSDL (xem mục 4) |
| `DB_SSL` | `true` nếu CSDL ở máy khác / dịch vụ thuê |
| `JWT_ACCESS_SECRET`, `DEVICE_SECRET` | mỗi khóa ≥ 32 ký tự ngẫu nhiên, **hai khóa khác nhau**: `openssl rand -base64 48` |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | `true` (đã đặt sẵn trong `docker-compose.yml`) để lấy đúng IP sau nginx |
| `PUBLIC_BASE_URL` | `https://diemdanh.tdc.edu.vn` (được in vào mã QR; sai sẽ làm QR không dùng được) |

Đổi `JWT_ACCESS_SECRET` sẽ đăng xuất mọi người; đổi `DEVICE_SECRET` làm sinh viên bị coi là thiết bị mới. Đừng đổi giữa đợt điểm danh.

### Redis và giới hạn upload

- Development một API instance: để `REDIS_URL` trống để tiếp tục dùng Map trong bộ nhớ. Mặc định `UPLOAD_MAX_CONCURRENT=4`; giảm giá trị này nếu máy dev ít RAM.
- Staging nhiều API instance: cấu hình cùng một `REDIS_URL` cho tất cả instance, ưu tiên `rediss://` tới Redis có TLS/mật khẩu riêng; đặt `REDIS_KEY_PREFIX` riêng cho từng môi trường. Ví dụ: `REDIS_URL=rediss://app:<URL-encoded-password>@redis-staging.internal:6380/0`.
- Không đưa URL chứa mật khẩu vào log hoặc source control. Redis đã cấu hình nhưng không kết nối được sẽ khiến rate limit/AccessCode trả `503`; hệ thống không tự rơi về Map vì như vậy làm sai trạng thái dùng chung. Redis chưa cấu hình vẫn giữ hành vi cũ đơn instance.
- Cả public rate limiter, Nest global/login throttler và AccessCode lockout dùng Redis khi đã cấu hình; Lua cập nhật counter/block và TTL nguyên tử, AccessCode lockout có TTL 15 phút. Transport hiện là RESP2 tối giản trên `node:net`/`node:tls` (không thêm dependency ngoài); mỗi API instance giữ một kết nối tuần tự, hàng đợi tối đa 1.000 lệnh, timeout 3 giây. Vì chưa kiểm chứng với Redis server thật và không có connection pool, staging phải xác minh Redis 6+ / TLS / ACL thực tế, đo độ trễ/queue trước khi dùng lưu lượng lớn; nên cân nhắc thay bằng client Redis được duy trì nếu throughput cần cao. Prefix phải giống nhau giữa các instance của cùng môi trường và khác nhau giữa các môi trường.
- Upload dùng memory storage, file tối đa 500KB và giải mã ảnh tối đa 12MP. Semaphore giới hạn đồng thời theo từng API instance; mặc định 4, cấu hình từ 1 đến 16. Khi đủ slot, trả `503` và `Retry-After: 1`; request đang chạy giữ slot suốt parse multipart, giải mã và lưu DB, sau đó buffer được xóa và slot được nhả khi pipeline thành công hoặc lỗi. Ước lượng bảo thủ cho ảnh RGBA 12MP là khoảng 48MiB dữ liệu pixel mỗi decoder, chưa gồm overhead libvips/Node và buffer file; 4 slot có thể cần khoảng 192MiB trở lên. Đo RSS/CPU trên cấu hình staging với ảnh lớn và peak concurrency trước khi chọn giá trị. Giới hạn này là mỗi process, nên tổng đồng thời xấp xỉ `UPLOAD_MAX_CONCURRENT × số API instance`.

## 3. Dựng và chạy

```bash
npm ci
npm run build                                  # API + giao diện
sudo mkdir -p /var/www/tdc-qr && sudo cp -r apps/web/dist/* /var/www/tdc-qr/

docker compose up -d --build                   # db + migrate + api (api chỉ nghe 127.0.0.1:3000)
docker compose run --rm api node dist/cli/create-admin.js --email ten@tdc.edu.vn --name "Họ tên"
```

Cập nhật phiên bản mới: `git pull`, `npm ci && npm run build`, chép lại `dist`, `docker compose up -d --build` (tác vụ `migrate` tự chạy trước khi `api` khởi động).

**Trước khi cập nhật có migration:** bật cửa sổ bảo trì, tạo và kiểm tra bản sao lưu theo mục 6. Không triển khai migration trên dữ liệu thật nếu chưa có bản backup đã xác minh.

## 4. Cơ sở dữ liệu

- **Không mở cổng 3306 ra ngoài** (compose chỉ `expose` trong mạng nội bộ). Nếu dùng CSDL thuê, chỉ cho phép địa chỉ máy chủ ứng dụng.
- **Nên dùng hai tài khoản** (hiện `docker-compose.yml` dùng chung một tài khoản cho cả `migrate` và `api` — việc tách là khuyến nghị, **chưa làm sẵn**):
  ```sql
  -- tài khoản chạy migration (chỉ dùng lúc nâng cấp)
  CREATE USER 'tdc_migrate'@'%' IDENTIFIED BY '...';
  GRANT ALL ON tdc_qr.* TO 'tdc_migrate'@'%';
  -- tài khoản của ứng dụng: không được sửa cấu trúc bảng
  CREATE USER 'tdc_app'@'%' IDENTIFIED BY '...';
  GRANT SELECT, INSERT, UPDATE, DELETE ON tdc_qr.* TO 'tdc_app'@'%';
  ```
- Bộ ký tự `utf8mb4`. Tìm kiếm tiếng Việt không phân biệt dấu dựa vào collation `*_ci` của MySQL 8.4; chữ "đ" được xử lý riêng trong mã (xem `activities.service.ts`).
- Khi `REDIS_URL` trống, AccessCode lockout và rate-limit bucket vẫn nằm trong bộ nhớ từng tiến trình; chỉ triển khai một instance. Khi cấu hình Redis, các trạng thái này được chia sẻ qua Redis TTL và cập nhật nguyên tử. Sticky session không bảo vệ khi restart hoặc failover.

## 5. nginx

Tệp mẫu: `deploy/nginx/tdc-qr.conf`. Sao vào `/etc/nginx/conf.d/`, thay tên miền và đường dẫn chứng chỉ, rồi `nginx -t && systemctl reload nginx`. Tệp đã gồm:

- chuyển `http` → `https`, TLS 1.2/1.3;
- `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (chỉ cho `geolocation=(self)`), `Content-Security-Policy` chặt (`default-src 'self'`; `img-src` chỉ thêm nền bản đồ CARTO (`*.basemaps.cartocdn.com`); `font-src` có `data:` vì Vite nhúng font nhỏ);
- `/api/` chuyển về backend, **giữ nguyên `Host` kể cả cổng** (backend so `Origin` với `Host`; dùng `$host` sẽ làm mất phiên khi chạy cổng lạ) và **ghi đè** `X-Forwarded-For` bằng IP thật (không tin header do client gửi);
- giới hạn tần suất thô theo IP, chỉ để chống DDoS: `/api/public/` (trang điểm danh) 300 yêu cầu/giây, đợt 1000; phần quản trị 50 yêu cầu/giây, đợt 200; vượt ngưỡng trả **429**. Sinh viên dùng 4G/5G, nhưng nhà mạng dùng CGNAT nên nhiều máy vẫn có thể chung một IPv4. Giới hạn thật nằm trong API (theo thiết bị / MSSV). Sau một sự kiện đông, đo xem một IP gom tối đa bao nhiêu máy để chỉnh `rate` / `burst`:

  ```sql
  SELECT ip, COUNT(DISTINCT device_id) AS so_thiet_bi FROM attendances
   WHERE event_id = '<id-su-kien>' AND source = 'SELF' GROUP BY ip ORDER BY so_thiet_bi DESC LIMIT 20;
  ```
- `/assets/` cache 1 năm, `index.html` không cache, mọi đường dẫn khác trả `index.html` (React Router), chặn tệp ẩn.

## 6. Sao lưu và khôi phục

```bash
# /etc/tdc-qr/backup.cnf  (chmod 600)
[client]
user=tdc_backup
password=...
host=127.0.0.1

# crontab: 2 giờ sáng hằng ngày, giữ 14 ngày
0 2 * * * BACKUP_DIR=/var/backups/tdc-qr DB_NAME=tdc_qr DEFAULTS_FILE=/etc/tdc-qr/backup.cnf /opt/tdc-qr/deploy/backup/backup.sh >> /var/log/tdc-qr-backup.log 2>&1
```

`backup.sh` tạo bản dump nhất quán (`--single-transaction`, không khóa bảng), nén, kiểm tra tệp hợp lệ và có bảng, đặt quyền `600`, rồi xóa bản cũ hơn `KEEP_DAYS`. Mật khẩu không đưa lên dòng lệnh.

Khôi phục: `restore.sh <tệp.sql.gz> <tên_csdl_đích>`; **từ chối ghi đè** nếu CSDL đích đã có bảng (đặt `FORCE=1` khi chắc chắn). Cách an toàn: khôi phục sang một CSDL mới, kiểm tra, rồi mới đổi `DB_NAME`.

Diễn tập backup/restore phải dùng database thử nghiệm có tên chứa `_test`, tài khoản riêng có quyền tạo database đích, thư mục backup scratch riêng và tên đích mới chứa `_restore_drill_`. Ví dụ trên máy có Bash, `mysql`, `mysqldump`, `gzip`, `sha256sum`:

```bash
SOURCE_DB=tdc_qr_test \
TARGET_DB=tdc_qr_test_restore_drill_20261222 \
BACKUP_DIR=/var/tmp/tdc-qr-backup-drill \
DEFAULTS_FILE=/etc/tdc-qr/test.cnf \
DRILL_CONFIRM=YES \
./deploy/backup/drill.sh
```

Dừng mọi ghi vào database test trong lúc diễn tập để các checksum so sánh cùng một trạng thái. Script yêu cầu source kết thúc bằng `_test`/`_testing`, xác nhận tường minh `DRILL_CONFIRM=YES`, target mới, cùng thư mục backup scratch trống; nếu target tồn tại hoặc thư mục scratch không trống, nó dừng mà không xóa/ghi đè. Sau đó tạo backup, restore vào target mới, so số bảng và SHA-256 của schema + dữ liệu, chạy `CHECK TABLE`, rồi **giữ nguyên backup và database target** để kiểm tra thủ công. Không cấp credentials production cho quy trình diễn tập. Chỉ thử nếu chắc chắn `SOURCE_DB` là disposable.

**Bản sao lưu chứa họ tên, MSSV, ảnh chân dung và ảnh minh chứng của sinh viên** — lưu nơi hạn chế quyền truy cập, và **chép ra một máy / nơi khác** (sao lưu cùng ổ đĩa không cứu được khi hỏng ổ). Ảnh minh chứng được lưu dạng BLOB trong MySQL nên nằm trong bản dump; ảnh chân dung hồ sơ được giữ lại theo chính sách hiện tại. **Nên định kỳ thử khôi phục** (ví dụ mỗi quý) vì bản sao lưu chưa từng khôi phục thì chưa chắc dùng được.

Chứng nhận đã phát hành cũng được lưu dạng BLOB trong `honor_publication_artifacts`, cùng lịch sử tại `honor_publications`; các bản này nằm trong dump MySQL và cần được bảo vệ như dữ liệu cá nhân. Chính sách tự xóa ảnh minh chứng sau 24 tháng **không áp dụng** cho file chứng nhận. Hiện không có tác vụ tự xóa chứng nhận; cần lập chính sách lưu trữ riêng trước khi triển khai nếu muốn giới hạn thời gian giữ.

### Quy trình migration và phục hồi an toàn

1. Dừng ghi dữ liệu hoặc bật bảo trì; tạo backup nhất quán trước khi chạy migration và kiểm tra archive bằng `gzip -t <tệp.sql.gz>`.
2. Khôi phục thử backup vào một database rỗng có tên khác, kiểm tra các bảng và dữ liệu quan trọng; không dùng database đang có dữ liệu làm nơi thử.
3. Chạy migration theo quy trình triển khai. Theo dõi log migration và kiểm tra API trước khi mở lại ghi dữ liệu.
4. Không chạy `migration:revert` trên database đã có dữ liệu. `down()` của migration tuyên dương xóa các bảng tính năng cùng hồ sơ, minh chứng và nhật ký; đây không phải rollback bảo toàn dữ liệu. Setting `honor_evidence_retention_months` được giữ nguyên sau `down()` vì có thể đã tồn tại trước migration.
5. Nếu cần quay lại phiên bản trước, dừng ghi, khôi phục backup trước migration vào một database mới, xác minh database đó rồi mới chuyển cấu hình ứng dụng sau khi được phê duyệt. Mọi thay đổi phát sinh sau thời điểm backup cần được đối soát riêng; không khôi phục đè lên database hiện tại.

Không có quy trình rollback schema tự động và không mất dữ liệu cho migration tuyên dương. Chỉ khôi phục từ backup đã xác minh hoặc lập migration tiến mới sau khi có kế hoạch và phê duyệt.

Migration `1795000000000-add-honor-publication-files` bổ sung bảng lưu file chứng nhận. `down()` chỉ cho phép bỏ bảng này khi không còn file; nếu còn dữ liệu, migration dừng và yêu cầu backup/phục hồi có kế hoạch. Đây chỉ là chốt an toàn cho riêng bảng file, **không** làm cho rollback toàn bộ migration tuyên dương trở nên an toàn. Chưa thực thi migration hoặc rollback trên database thật.

## 7. Dữ liệu cá nhân

- `data_retention_months` (Cấu hình, mặc định 6): sau số tháng này, backend **tự xóa** tọa độ, khoảng cách, địa chỉ IP và thông tin trình duyệt của từng lượt điểm danh (chạy mỗi ngày, lần đầu sau khi khởi động 5 phút). MSSV, họ tên, giờ điểm danh và kết quả duyệt được **giữ** vì còn dùng cho điểm rèn luyện và tra cứu. Cờ gắn trên lượt (ví dụ "ngoài vùng GPS") vẫn còn, nhưng không còn tọa độ gốc để kiểm lại.
- `honor_evidence_retention_months` (Cấu hình, mặc định 24): backend tự xóa ảnh minh chứng tuyên dương quá hạn mỗi ngày. Chỉ xóa tệp không còn được dùng làm minh chứng hay ảnh chân dung; hồ sơ tuyên dương và ảnh chân dung không bị chính sách này xóa.
- Chứng nhận đã phát hành được lưu riêng trong `honor_publication_artifacts`; không bị job dọn minh chứng tác động và hiện không có retention tự động.
- Upload dùng memory storage; giới hạn đồng thời theo process và ước lượng RAM/CPU nằm ở mục 2. Bằng chứng đo tải peak với file lớn vẫn cần thực hiện trên staging. Nếu cần throughput cao, đánh giá lưu tạm an toàn/object storage và xử lý có quota trước khi tăng slot.
- Ảnh minh chứng và ảnh chân dung là dữ liệu cá nhân, được lưu trong MySQL và có trong bản sao lưu; giới hạn quyền truy cập các bản sao lưu tương ứng.
- Mọi thao tác nhạy cảm đều có nhật ký (Đoàn trường xem ở mục Nhật ký). Nhật ký không chứa mật khẩu hay khóa.
- Nên thông báo cho sinh viên mục đích thu thập vị trí (chỉ để xác nhận có mặt tại buổi) trên trang điểm danh hoặc quy chế của trường.

## 8. Kiểm thử tải

Xem `loadtest/README.md` (k6: 2.000 sinh viên trong 3 phút rồi đợt đỉnh 100 lượt/giây). **Chỉ chạy vào máy chủ thử**. Nên chạy một lần trên máy chủ thật trước ngày dùng đầu tiên.

## 9. Danh sách kiểm tra trước ngày đầu tiên

- [ ] `https://…/` mở được, ổ khóa hợp lệ; `https://…/api/healthz` trả 200.
- [ ] Đăng nhập Đoàn trường, **đổi mật khẩu**, tạo tài khoản quản lý từng khoa.
- [ ] Tạo năm học (mục "Năm học và lĩnh vực") trước khi tạo hoạt động.
- [ ] Tạo sự kiện thử, quét QR bằng điện thoại thật (cả iPhone và Android), xác nhận lấy được GPS.
- [ ] Chạy `backup.sh` một lần và **khôi phục thử** sang CSDL tạm.
- [ ] Đặt lịch sao lưu và kiểm tra có chép ra nơi khác.
- [ ] Đã đặt `PUBLIC_BASE_URL` đúng tên miền thật (in thử một mã QR và đọc lại).

## Đã kiểm chứng

| Hạng mục | Cách kiểm | Kết quả |
|---|---|---|
| Cấu hình nginx | `nginx -t` + chạy thật (bản 1.24) với chứng chỉ tự ký, chuyển `/api` sang backend thật, `curl` các header | Cú pháp đạt; header đủ; `/diem-danh/abc` trả 200 (SPA); `/api/...` tới backend; `/.env` trả 403; `http` chuyển 301 |
| CSP thực tế | Duyệt giao diện quản trị bằng Chromium qua nginx, bắt lỗi CSP | Không còn vi phạm sau khi thêm `font-src data:`. Tìm ra và sửa: `Host $host` làm mất phiên khi tải lại trang ở cổng lạ |
| Sao lưu / khôi phục | Sao lưu DB dev, khôi phục sang DB tạm, so số dòng 7 bảng; thử từ chối ghi đè, xóa bản cũ, tên DB lạ | Khớp; quyền tệp `600`. Tìm ra và sửa: kiểm tra `grep -q` + `pipefail` luôn báo lỗi nhầm |
| Backup/restore drill script | Chưa chạy trong phiên hiện tại: môi trường không có MySQL client/Docker Engine khả dụng | Có script đối chiếu hash schema/data và CHECK TABLE; cần diễn tập lại trên DB test sau khi có môi trường MySQL |
| Ẩn danh hóa vị trí | Test e2e (5 ca) | Đạt |

## Chưa kiểm chứng

- **Docker**: môi trường phát triển không có Docker, nên `docker compose up` và image production **chưa chạy thử ở đây** (CI có dựng image và quét Trivy). Hãy chạy thử trước khi dùng thật.
- **MySQL 8.4**: kiểm thử cục bộ chạy trên MariaDB 10.11; MySQL 8.4 chỉ được kiểm qua CI. Việc này từng lộ lỗi thật (`last_value` là từ khóa của MySQL 8). Bản sao lưu / khôi phục mới thử trên MariaDB.
- **Chứng chỉ HTTPS thật, Let's Encrypt, HTTP/2 qua Internet**: chỉ thử với chứng chỉ tự ký.
- **Nền bản đồ CARTO** (dữ liệu OpenStreetMap): môi trường thử không ra Internet nên chưa thấy ảnh nền thật; CSP đã cho phép `*.basemaps.cartocdn.com`. Đổi từ `tile.openstreetmap.org` vì một số nhà mạng Việt Nam chặn tên miền này (DNS trả 127.0.0.1 + reset TLS).
- **iOS Safari / Android Chrome thật**: mới thử bằng Chromium giả lập điện thoại.
- **Tải thật** (k6) chưa chạy trên máy chủ thật; số đo ở `docs/nhat-ky/giai-doan-5.md` là trên máy dev.
