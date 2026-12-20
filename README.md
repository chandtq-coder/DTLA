# Quy trình vận hành nhà máy phân bón (PWA + quản trị)

Bản chạy trực tuyến: https://chandtq-coder.github.io/DTLA/ · Trang quản trị: https://chandtq-coder.github.io/DTLA/admin.html

Ứng dụng web cài được, chạy ngoại tuyến, giúp nhà máy phân bón vận hành theo pháp luật Việt Nam.

**Ứng dụng (index.html)**
- **Tổng quan**: tiến độ hồ sơ, nghĩa vụ quá hạn, kiểm tra trong ngày.
- **Hồ sơ**: 17 giấy phép, chứng nhận cần có, chia theo giai đoạn.
- **Quy trình**: 15 quy trình chuẩn (QT-01 đến QT-15); bước có dấu `!` là điểm kiểm soát bắt buộc. Có tìm kiếm và in.
- **Lịch**: 27 nghĩa vụ định kỳ; nhập ngày thực hiện gần nhất, ứng dụng tính hạn tiếp theo.
- **Hằng ngày**: danh mục tự kiểm tra theo ca.
- **Tài khoản**: đăng nhập để dùng chung dữ liệu với nhà máy (khi đã nối máy chủ).

**Trang quản trị (admin.html)**
- **Tổng quan** mọi nhà máy: % hồ sơ đã có, % kiểm tra hôm nay, nghĩa vụ quá hạn hoặc sắp đến hạn, lần cập nhật gần nhất.
- **Từng nhà máy**: bảng nghĩa vụ (xuất CSV), hồ sơ còn thiếu, bảng kiểm tra 14 ngày, nhân viên (mời, đổi quyền, chức danh, gỡ), nhật ký thay đổi.
- **Nội dung** (chỉ quản trị hệ thống): sửa quy trình, văn bản luật, hồ sơ, nghĩa vụ, mục kiểm tra; có hiệu lực ngay cho mọi người.

Khi chưa nối máy chủ (`js/config.js` để trống), ứng dụng chạy chế độ cá nhân như bản cũ: dữ liệu chỉ lưu trên thiết bị.

> Tài liệu tham khảo, không thay thế tư vấn pháp lý. Từ năm 2025 bộ máy nhà nước đã sắp xếp lại, cơ quan tiếp nhận hồ sơ có thể đã đổi. Luôn kiểm tra hiệu lực văn bản trước khi áp dụng.

## Phân quyền

| Vai trò | Được làm |
|---|---|
| Khách (chưa đăng nhập) | Đọc quy trình, luật; dữ liệu cá nhân trên thiết bị |
| Nhân viên | Xem và cập nhật hồ sơ, lịch, kiểm tra hằng ngày của nhà máy mình |
| Quản trị nhà máy | Mời, gỡ, đổi quyền nhân viên; xem báo cáo, nhật ký của nhà máy mình |
| Quản trị hệ thống | Mọi nhà máy; tạo, xóa nhà máy; sửa nội dung |

Quyền được kiểm soát ngay trong cơ sở dữ liệu bằng Row Level Security (`supabase/schema.sql`), không phụ thuộc giao diện.

## Cài đặt máy chủ Supabase (một lần)

1. Tạo tài khoản tại https://supabase.com, bấm **New project**. Chọn vùng **Southeast Asia (Singapore)**, đặt mật khẩu cơ sở dữ liệu và lưu lại.
2. Vào **SQL Editor > New query**, dán toàn bộ `supabase/schema.sql`, bấm **Run**. Làm tiếp như vậy với `supabase/seed.sql` để nạp nội dung mặc định.
3. Vào **Authentication > URL Configuration**:
   - **Site URL**: `https://chandtq-coder.github.io/DTLA/`
   - **Redirect URLs**: thêm `https://chandtq-coder.github.io/DTLA/` và `https://chandtq-coder.github.io/DTLA/admin.html`
4. Vào **Project Settings > API**, chép **Project URL** và khóa **anon public** vào `js/config.js`. Khóa anon được phép công khai. **Không bao giờ** dùng khóa `service_role` trong mã nguồn.
5. Mở ứng dụng, vào **Tài khoản > Tạo tài khoản** bằng email của bạn, rồi bấm liên kết trong thư xác nhận.
6. Cấp quyền quản trị hệ thống cho chính bạn trong **SQL Editor**:
   ```sql
   update public.profiles set is_super_admin = true where email = 'email-cua-ban@vidu.vn';
   ```
7. Mở `admin.html`, bấm **Thêm nhà máy**, rồi mời nhân viên bằng email ở thẻ **Nhân viên**.

Nhân viên được mời: mở ứng dụng, vào **Tài khoản**, tạo tài khoản bằng **đúng email được mời**, xác nhận email, đăng nhập. Họ tự vào đúng nhà máy với quyền đã gán.

**Lưu ý vận hành**
- Giữ bật **Confirm email** (mặc định). Lời mời chỉ có hiệu lực khi email đã được xác nhận; tắt đi thì ai cũng có thể đăng ký bằng email người khác để nhận lời mời.
- Máy chủ gửi thư mặc định của Supabase chỉ gửi được vài thư mỗi giờ. Khi dùng thật, cấu hình SMTP riêng tại **Authentication > Emails > SMTP Settings**.
- Gói miễn phí tạm dừng dự án sau một tuần không có truy cập; vào trang Supabase bấm **Restore** để chạy lại. Gói trả phí có sao lưu hằng ngày.
- Nâng cấp lược đồ: chạy lại `schema.sql` (chạy lại nhiều lần không sao). `seed.sql` không ghi đè nội dung đã sửa trên trang quản trị.

## Kiến trúc

- Trang tĩnh trên GitHub Pages gọi thẳng Supabase (Postgres + đăng nhập) bằng `js/vendor/supabase.js` (supabase-js 2.120.1, giấy phép MIT, đóng gói sẵn để chạy ngoại tuyến).
- `js/api.js`: mọi lệnh gọi máy chủ. `js/content.js`: nội dung mặc định trong `js/data.js`, ghi đè bằng bản trên máy chủ, lưu đệm trên thiết bị.
- Mất mạng: ứng dụng dùng dữ liệu đã lưu; thay đổi vào hàng đợi và tự gửi khi có mạng lại.
- Bảng: `factories`, `profiles`, `memberships`, `invites`, `content`, `permit_status`, `obligation_status`, `daily_checks`, `activity_log` (nhật ký tự ghi bằng trigger). Hàm báo cáo: `factory_overview`, `factory_members`.

## Phát triển

```
npm start          # http://localhost:8080/
npm test           # kiểm thử dữ liệu, tính hạn, nội dung
npm run seed       # sinh lại supabase/seed.sql sau khi sửa js/data.js
PGHOST=... PGPORT=... PGUSER=postgres npm run test:db   # kiểm thử phân quyền trên Postgres tại chỗ
```
Đổi `VERSION` trong `sw.js` mỗi lần phát hành để người dùng nhận bản mới.
