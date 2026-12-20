-- Kiểm thử phân quyền. Chạy bằng run-local.sh. Mọi lỗi đều dừng với ON_ERROR_STOP.
\set ON_ERROR_STOP on
\o /dev/null
set client_min_messages = notice;
create or replace function pg_temp.as_user(uid text) returns void language sql as
  $$ select set_config('request.jwt.claim.sub', coalesce(uid, ''), false) $$;
create or replace function pg_temp.expect_fail(q text, what text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then raise notice 'OK (bị chặn): %', what; return; end;
  raise exception 'FAIL: lẽ ra phải bị chặn: %', what;
end $$;
create or replace function pg_temp.eq(got bigint, want bigint, what text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL: % = %, mong đợi %', what, got, want; end if;
  raise notice 'OK: % = %', what, got;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Người dùng: S (super admin), A (admin NM1), B (staff NM1), C (staff NM2), X (chưa xác nhận email)
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'S@x.vn', now()),
  ('00000000-0000-0000-0000-0000000000a1', 'a@x.vn', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'b@x.vn', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'c@x.vn', now());
update public.profiles set is_super_admin = true where email = 's@x.vn';
select pg_temp.eq((select count(*) from public.profiles), 4, 'profile tự tạo khi đăng ký');

insert into public.factories (id, name) values
  ('10000000-0000-0000-0000-000000000001', 'Nhà máy 1'), ('10000000-0000-0000-0000-000000000002', 'Nhà máy 2');
insert into public.memberships values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'admin', 'GD', now()),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000c1', 'staff', 'QA', now());

-- ===== Khách (anon)
set role anon; select pg_temp.as_user(null);
select pg_temp.eq((select count(*) from public.content), 8, 'anon đọc nội dung');
select pg_temp.expect_fail($$select * from public.factories$$, 'anon đọc nhà máy');
select pg_temp.expect_fail($$update public.content set data = '[]' where key = 'laws'$$, 'anon sửa nội dung (không có quyền UPDATE)');
reset role;

-- ===== Admin nhà máy 1 mời B (đã có tài khoản) và D (chưa có)
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.invites (factory_id, email, role, job_role) values
  ('10000000-0000-0000-0000-000000000001', 'b@x.vn', 'staff', 'KHO'),
  ('10000000-0000-0000-0000-000000000001', 'd@x.vn', 'staff', 'QC');
select pg_temp.eq((select count(*) from public.memberships where factory_id = '10000000-0000-0000-0000-000000000001'), 2, 'B được thêm ngay vào NM1');
select pg_temp.eq((select count(*) from public.invites), 1, 'lời mời D còn chờ');
select pg_temp.eq((select count(*) from public.factory_members('10000000-0000-0000-0000-000000000001')), 2, 'admin thấy danh sách thành viên');
select pg_temp.eq((select count(*) from public.factories), 1, 'admin chỉ thấy nhà máy mình');
select pg_temp.expect_fail($$insert into public.invites (factory_id, email) values ('10000000-0000-0000-0000-000000000002', 'z@x.vn')$$, 'admin NM1 mời vào NM2');
select pg_temp.expect_fail($$insert into public.factories (name) values ('NM lạ')$$, 'admin tạo nhà máy');
update public.content set data = '[]' where key = 'laws';
select pg_temp.eq((select jsonb_array_length(data) from public.content where key = 'laws'), 20, 'admin không sửa được nội dung');
select pg_temp.expect_fail($$update public.profiles set is_super_admin = true where id = auth.uid()$$, 'tự nâng quyền super admin');
reset role;

-- D đăng ký: chưa xác nhận email thì chưa vào nhà máy; xác nhận rồi mới vào
insert into auth.users values ('00000000-0000-0000-0000-0000000000d1', 'D@x.vn', null);
select pg_temp.eq((select count(*) from public.memberships where user_id = '00000000-0000-0000-0000-0000000000d1'), 0, 'D chưa xác nhận: chưa là thành viên');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000d1';
select pg_temp.eq((select count(*) from public.memberships where user_id = '00000000-0000-0000-0000-0000000000d1' and job_role = 'QC'), 1, 'D xác nhận: thành viên NM1');
select pg_temp.eq((select count(*) from public.invites), 0, 'lời mời đã dùng bị xóa');

-- ===== Staff B ghi dữ liệu NM1
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into public.permit_status (factory_id, permit_id, done) values ('10000000-0000-0000-0000-000000000001', 'p01', true);
insert into public.obligation_status (factory_id, obligation_id, last_date) values ('10000000-0000-0000-0000-000000000001', 'o08', '2025-01-01');
insert into public.obligation_status (factory_id, obligation_id, last_date) values ('10000000-0000-0000-0000-000000000001', 'o13', '2026-10-01');
insert into public.daily_checks (factory_id, day, item_id, checked) values
  ('10000000-0000-0000-0000-000000000001', '2026-12-20', 'd01', true),
  ('10000000-0000-0000-0000-000000000001', '2026-12-20', 'd02', true),
  ('10000000-0000-0000-0000-000000000001', '2026-12-20', 'd03', false);
select pg_temp.eq((select count(*) from public.permit_status where updated_by = auth.uid()), 1, 'updated_by ghi đúng người');
select pg_temp.expect_fail($$insert into public.permit_status (factory_id, permit_id, done) values ('10000000-0000-0000-0000-000000000002', 'p01', true)$$, 'B ghi vào NM2');
select pg_temp.expect_fail($$insert into public.invites (factory_id, email) values ('10000000-0000-0000-0000-000000000001', 'y@x.vn')$$, 'staff mời người');
update public.memberships set role = 'admin' where user_id = auth.uid();
select pg_temp.eq((select count(*) from public.memberships where role = 'admin' and user_id = auth.uid()), 0, 'B vẫn là staff');
select pg_temp.eq((select count(*) from public.activity_log), 0, 'staff không đọc nhật ký');
delete from public.daily_checks;
select pg_temp.eq((select count(*) from public.daily_checks), 3, 'staff không xóa được dữ liệu');
reset role;

-- ===== Staff C (NM2) không thấy NM1
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.eq((select count(*) from public.permit_status), 0, 'C không thấy dữ liệu NM1');
select pg_temp.eq((select count(*) from public.factory_overview('2026-12-20')), 1, 'C chỉ thấy tổng quan NM2');
select pg_temp.eq((select count(*) from public.factory_members('10000000-0000-0000-0000-000000000001')), 0, 'C không xem thành viên NM1');
select pg_temp.eq((select count(*) from public.profiles), 1, 'C chỉ thấy hồ sơ của mình');
reset role;

-- ===== Admin A xem báo cáo
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.eq((select permits_done from public.factory_overview('2026-12-20')), 1, 'hồ sơ đã có');
select pg_temp.eq((select permits_total from public.factory_overview('2026-12-20')), 17, 'tổng hồ sơ');
select pg_temp.eq((select daily_done from public.factory_overview('2026-12-20')), 2, 'kiểm tra hôm nay');
select pg_temp.eq((select obligations_over from public.factory_overview('2026-12-20')), 1, 'nghĩa vụ quá hạn (o08)');
select pg_temp.eq((select obligations_soon from public.factory_overview('2026-12-20')), 1, 'nghĩa vụ sắp đến hạn (o13)');
select pg_temp.eq((select obligations_unset from public.factory_overview('2026-12-20')), 25, 'nghĩa vụ chưa nhập');
select pg_temp.eq((select count(*) from public.activity_log), 6, 'admin đọc nhật ký');
select pg_temp.eq((select count(*) from public.profiles), 3, 'admin thấy hồ sơ nhân viên NM1');
update public.memberships set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.eq((select count(*) from public.memberships where role = 'admin' and factory_id = '10000000-0000-0000-0000-000000000001'), 2, 'admin đổi vai trò B');
reset role;

-- ===== Super admin
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.eq((select count(*) from public.factory_overview('2026-12-20')), 2, 'super admin thấy mọi nhà máy');
update public.content set data = data || '[{"id":"d99","area":"Cuối ca","t":"Mục thử"}]'::jsonb where key = 'daily';
select pg_temp.eq((select daily_total from public.factory_overview('2026-12-20') where name = 'Nhà máy 1'), 16, 'sửa nội dung có hiệu lực');
insert into public.factories (name) values ('Nhà máy 3');
select pg_temp.eq((select count(*) from public.factories), 3, 'super admin tạo nhà máy');
reset role;

\o
\echo 'TẤT CẢ KIỂM THỬ ĐẠT'
