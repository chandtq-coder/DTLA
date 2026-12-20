-- Lược đồ Supabase cho ứng dụng Quy trình vận hành nhà máy phân bón.
-- Chạy một lần trong Supabase: SQL Editor > New query > dán toàn bộ tệp > Run.
-- Chạy lại được (idempotent) khi nâng cấp.
--
-- Vai trò:
--   super admin  (profiles.is_super_admin): tạo nhà máy, sửa nội dung, toàn quyền.
--   admin        (memberships.role = 'admin'): quản lý nhân viên và xem báo cáo của nhà máy mình.
--   staff        (memberships.role = 'staff'): đánh dấu hồ sơ, lịch, kiểm tra hằng ngày của nhà máy mình.
--   khách chưa đăng nhập: chỉ đọc nội dung (quy trình, luật...).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- Bảng
create table if not exists public.factories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  address text check (length(address) <= 500),
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text check (length(full_name) <= 200),
  is_super_admin boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists profiles_email_idx on public.profiles (lower(email));

create table if not exists public.memberships (
  factory_id uuid not null references public.factories (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'staff' check (role in ('admin', 'staff')),
  job_role text check (length(job_role) <= 20),
  created_at timestamptz not null default now(),
  primary key (factory_id, user_id)
);
create index if not exists memberships_user_idx on public.memberships (user_id);

create table if not exists public.invites (
  factory_id uuid not null references public.factories (id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%_@_%'),
  role text not null default 'staff' check (role in ('admin', 'staff')),
  job_role text check (length(job_role) <= 20),
  invited_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (factory_id, email)
);

create table if not exists public.content (
  key text primary key check (key in ('meta', 'roles', 'laws', 'permits', 'stages', 'sops', 'obligations', 'daily')),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create table if not exists public.permit_status (
  factory_id uuid not null references public.factories (id) on delete cascade,
  permit_id text not null check (length(permit_id) <= 40),
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (factory_id, permit_id)
);

create table if not exists public.obligation_status (
  factory_id uuid not null references public.factories (id) on delete cascade,
  obligation_id text not null check (length(obligation_id) <= 40),
  last_date date,
  cycle_days int check (cycle_days between 1 and 3650),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (factory_id, obligation_id)
);

create table if not exists public.daily_checks (
  factory_id uuid not null references public.factories (id) on delete cascade,
  day date not null,
  item_id text not null check (length(item_id) <= 40),
  checked boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (factory_id, day, item_id)
);

create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  factory_id uuid references public.factories (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  kind text not null,
  item_id text,
  detail jsonb,
  at timestamptz not null default now()
);
create index if not exists activity_log_factory_idx on public.activity_log (factory_id, at desc);

-- ---------------------------------------------------------------- Hàm phân quyền
create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_super_admin from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.is_member(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin()
      or exists (select 1 from public.memberships where factory_id = fid and user_id = auth.uid())
$$;

create or replace function public.is_factory_admin(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin()
      or exists (select 1 from public.memberships where factory_id = fid and user_id = auth.uid() and role = 'admin')
$$;

-- Người dùng có cùng nhà máy (để admin nhà máy thấy hồ sơ nhân viên của mình)
create or replace function public.shares_factory_as_admin(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships a join public.memberships b on a.factory_id = b.factory_id
    where a.user_id = auth.uid() and a.role = 'admin' and b.user_id = uid)
$$;

-- ---------------------------------------------------------------- Trigger
-- Ghi người sửa và thời điểm
create or replace function public.stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['content', 'permit_status', 'obligation_status', 'daily_checks'] loop
    execute format('drop trigger if exists stamp on public.%I', t);
    execute format('create trigger stamp before insert or update on public.%I for each row execute function public.stamp()', t);
  end loop;
end $$;

-- Nhật ký thay đổi trạng thái
create or replace function public.log_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare item text; d jsonb;
begin
  if tg_table_name = 'permit_status' then item := new.permit_id; d := jsonb_build_object('done', new.done);
  elsif tg_table_name = 'obligation_status' then item := new.obligation_id; d := jsonb_build_object('last_date', new.last_date, 'cycle_days', new.cycle_days);
  else item := new.item_id; d := jsonb_build_object('day', new.day, 'checked', new.checked);
  end if;
  insert into public.activity_log (factory_id, user_id, kind, item_id, detail) values (new.factory_id, auth.uid(), tg_table_name, item, d);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['permit_status', 'obligation_status', 'daily_checks'] loop
    execute format('drop trigger if exists log on public.%I', t);
    execute format('create trigger log after insert or update on public.%I for each row execute function public.log_status()', t);
  end loop;
end $$;

-- Lời mời thành thành viên khi email đã được xác nhận
create or replace function public.accept_invites(uid uuid, mail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.memberships (factory_id, user_id, role, job_role)
    select factory_id, uid, role, job_role from public.invites where email = lower(mail)
    on conflict (factory_id, user_id) do update set role = excluded.role, job_role = excluded.job_role;
  delete from public.invites where email = lower(mail);
end $$;

create or replace function public.handle_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, lower(new.email))
    on conflict (id) do update set email = excluded.email;
  if new.email_confirmed_at is not null then
    perform public.accept_invites(new.id, new.email);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user on auth.users;
create trigger on_auth_user after insert or update of email, email_confirmed_at on auth.users
  for each row execute function public.handle_auth_user();

-- Mời người đã có tài khoản (đã xác nhận email): thêm ngay vào nhà máy
create or replace function public.handle_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select u.id into uid from auth.users u where lower(u.email) = new.email and u.email_confirmed_at is not null;
  if uid is not null then
    insert into public.profiles (id, email) values (uid, new.email) on conflict (id) do nothing;
    perform public.accept_invites(uid, new.email);
  end if;
  return null;
end $$;

drop trigger if exists on_invite on public.invites;
create trigger on_invite after insert or update on public.invites
  for each row execute function public.handle_invite();

-- ---------------------------------------------------------------- Báo cáo
-- Tổng quan các nhà máy mà người gọi được xem. today: ngày theo giờ Việt Nam nếu không truyền.
create or replace function public.factory_overview(today date default null)
returns table (
  factory_id uuid, name text, address text, members int,
  permits_done int, permits_total int,
  daily_done int, daily_total int,
  obligations_over int, obligations_soon int, obligations_unset int,
  last_activity timestamptz
)
language sql stable security invoker set search_path = public as $$
  with d as (select coalesce(today, (now() at time zone 'Asia/Ho_Chi_Minh')::date) as t),
  obl as (
    select f.id as fid, o->>'id' as oid,
           s.last_date,
           coalesce(s.cycle_days, (o->>'days')::int) as cyc
    from public.factories f
    cross join lateral jsonb_array_elements(coalesce((select data from public.content where key = 'obligations'), '[]')) o
    left join public.obligation_status s on s.factory_id = f.id and s.obligation_id = o->>'id'
  ),
  oblc as (
    select fid,
      count(*) filter (where last_date is not null and last_date + cyc < (select t from d))::int as over,
      count(*) filter (where last_date is not null and last_date + cyc >= (select t from d)
                         and last_date + cyc - (select t from d) <= greatest(30, round(cyc * 0.1)))::int as soon,
      count(*) filter (where last_date is null)::int as unset
    from obl group by fid
  )
  select f.id, f.name, f.address,
    (select count(*)::int from public.memberships m where m.factory_id = f.id),
    (select count(*)::int from public.permit_status p
       where p.factory_id = f.id and p.done
         and p.permit_id in (select x->>'id' from jsonb_array_elements(coalesce((select data from public.content where key = 'permits'), '[]')) x)),
    (select jsonb_array_length(coalesce((select data from public.content where key = 'permits'), '[]'))),
    (select count(*)::int from public.daily_checks c
       where c.factory_id = f.id and c.day = (select t from d) and c.checked
         and c.item_id in (select x->>'id' from jsonb_array_elements(coalesce((select data from public.content where key = 'daily'), '[]')) x)),
    (select jsonb_array_length(coalesce((select data from public.content where key = 'daily'), '[]'))),
    coalesce(oblc.over, 0), coalesce(oblc.soon, 0), coalesce(oblc.unset, 0),
    (select max(a.at) from public.activity_log a where a.factory_id = f.id)
  from public.factories f
  left join oblc on oblc.fid = f.id
  where public.is_member(f.id)
  order by f.name
$$;

-- Danh sách thành viên kèm email (admin nhà máy)
create or replace function public.factory_members(fid uuid)
returns table (user_id uuid, email text, full_name text, role text, job_role text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.email, p.full_name, m.role, m.job_role, m.created_at
  from public.memberships m join public.profiles p on p.id = m.user_id
  where m.factory_id = fid and public.is_member(fid)
  order by m.role, p.email
$$;

-- ---------------------------------------------------------------- Quyền truy cập
alter table public.factories enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.invites enable row level security;
alter table public.content enable row level security;
alter table public.permit_status enable row level security;
alter table public.obligation_status enable row level security;
alter table public.daily_checks enable row level security;
alter table public.activity_log enable row level security;

revoke all on public.factories, public.profiles, public.memberships, public.invites, public.content,
  public.permit_status, public.obligation_status, public.daily_checks, public.activity_log from anon, authenticated;
grant select on public.content to anon, authenticated;
grant insert, update, delete on public.content to authenticated;
grant select, insert, update, delete on public.factories, public.memberships, public.invites,
  public.permit_status, public.obligation_status, public.daily_checks to authenticated;
grant select on public.profiles, public.activity_log to authenticated;
grant update (full_name) on public.profiles to authenticated;
revoke execute on function public.accept_invites(uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_auth_user(), public.handle_invite(), public.log_status() from public, anon, authenticated;
grant execute on function public.factory_overview(date), public.factory_members(uuid),
  public.is_super_admin(), public.is_member(uuid), public.is_factory_admin(uuid) to authenticated;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('factories', 'profiles', 'memberships', 'invites', 'content', 'permit_status', 'obligation_status', 'daily_checks', 'activity_log')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
end $$;

create policy read on public.content for select using (true);
create policy write on public.content for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy read on public.factories for select to authenticated using (public.is_member(id));
create policy write on public.factories for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_super_admin() or public.shares_factory_as_admin(id));
create policy self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy read on public.memberships for select to authenticated using (public.is_member(factory_id));
create policy write on public.memberships for all to authenticated
  using (public.is_factory_admin(factory_id)) with check (public.is_factory_admin(factory_id));

create policy admin on public.invites for all to authenticated
  using (public.is_factory_admin(factory_id)) with check (public.is_factory_admin(factory_id));

create policy read on public.permit_status for select to authenticated using (public.is_member(factory_id));
create policy ins on public.permit_status for insert to authenticated with check (public.is_member(factory_id));
create policy upd on public.permit_status for update to authenticated using (public.is_member(factory_id)) with check (public.is_member(factory_id));
create policy del on public.permit_status for delete to authenticated using (public.is_factory_admin(factory_id));

create policy read on public.obligation_status for select to authenticated using (public.is_member(factory_id));
create policy ins on public.obligation_status for insert to authenticated with check (public.is_member(factory_id));
create policy upd on public.obligation_status for update to authenticated using (public.is_member(factory_id)) with check (public.is_member(factory_id));
create policy del on public.obligation_status for delete to authenticated using (public.is_factory_admin(factory_id));

create policy read on public.daily_checks for select to authenticated using (public.is_member(factory_id));
create policy ins on public.daily_checks for insert to authenticated with check (public.is_member(factory_id));
create policy upd on public.daily_checks for update to authenticated using (public.is_member(factory_id)) with check (public.is_member(factory_id));
create policy del on public.daily_checks for delete to authenticated using (public.is_factory_admin(factory_id));

create policy read on public.activity_log for select to authenticated using (public.is_factory_admin(factory_id));
