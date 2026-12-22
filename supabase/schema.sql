-- AstraPromoCenter database foundation
-- Jalankan sekali melalui Supabase Dashboard > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'Dealer' check (role in ('Super Admin','Admin','Dealer')),
  dealer_code text,
  created_at timestamptz not null default now()
);

create table if not exists public.promos (
  id uuid primary key default gen_random_uuid(),
  promo_code text unique not null,
  title text not null,
  description text,
  discount_nominal numeric(14,2),
  area text,
  start_date date,
  end_date date,
  claim_deadline date,
  terms text,
  supporting_documents text,
  banner_url text,
  is_published boolean not null default false,
  category text,
  created_at timestamptz not null default now(),
  constraint promo_dates_valid check (start_date is null or end_date is null or start_date <= end_date)
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  chassis text not null,
  dealer_code text not null,
  promo_code text not null references public.promos(promo_code) on update cascade,
  bast_date date not null,
  claim_date date,
  claim_result text,
  status text not null default 'Pending' check (status in ('Pending','Approved','Rejected')),
  submitted_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  promo_deadline date not null,
  created_at timestamptz not null default now(),
  unique(chassis, promo_code)
);

-- Upgrade instalasi yang sudah memakai versi schema sebelumnya.
alter table public.promos add column if not exists category text;
alter table public.sales add column if not exists status text not null default 'Pending';
alter table public.sales add column if not exists submitted_by uuid references auth.users(id) on delete set null;
alter table public.sales add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.sales add column if not exists reviewed_at timestamptz;
update public.sales set status = case when lower(coalesce(claim_result,'')) = 'approved' then 'Approved' when lower(coalesce(claim_result,'')) in ('rejected','ditolak') then 'Rejected' else 'Pending' end
where status = 'Pending' and lower(coalesce(claim_result,'')) in ('approved','rejected','ditolak');
do $$ begin
  alter table public.sales add constraint sales_status_valid check (status in ('Pending','Approved','Rejected'));
exception when duplicate_object then null;
end $$;

create index if not exists sales_dealer_code_idx on public.sales(dealer_code);
create index if not exists sales_promo_code_idx on public.sales(promo_code);
create index if not exists sales_bast_date_idx on public.sales(bast_date);

-- Profil otomatis dibuat untuk user Auth baru. Role awal selalu Dealer.
-- Pengelola harus mengisi nama/kode dealer dan menaikkan role secara manual.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role, dealer_code)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), 'Dealer', null)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.promos enable row level security;
alter table public.sales enable row level security;

-- Fungsi SECURITY DEFINER menghindari policy profiles memanggil dirinya sendiri (RLS recursion).
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) limit 1;
$$;

create or replace function public.current_user_dealer_code()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.dealer_code from public.profiles p where p.id = (select auth.uid()) limit 1;
$$;

-- Hapus policy bernama sama agar skrip dapat dijalankan ulang.
drop policy if exists "profile read self or admins" on public.profiles;
drop policy if exists "admin update profiles" on public.profiles;
drop policy if exists "published promos visible" on public.promos;
drop policy if exists "anon reads published promos" on public.promos;
drop policy if exists "admins manage promos" on public.promos;
drop policy if exists "dealer reads own sales" on public.sales;
drop policy if exists "admins manage sales" on public.sales;
drop policy if exists "dealers submit own claims" on public.sales;

create policy "profile read self or admins" on public.profiles
for select to authenticated
using (
  id = (select auth.uid())
  or public.current_user_role() in ('Admin','Super Admin')
);

create policy "admin update profiles" on public.profiles
for update to authenticated
using (public.current_user_role() in ('Admin','Super Admin'))
with check (public.current_user_role() in ('Admin','Super Admin'));

create policy "published promos visible" on public.promos
for select to authenticated
using (
  is_published = true
  or public.current_user_role() in ('Admin','Super Admin')
);

create policy "anon reads published promos" on public.promos
for select to anon
using (is_published = true);

create policy "admins manage promos" on public.promos
for all to authenticated
using (public.current_user_role() in ('Admin','Super Admin'))
with check (public.current_user_role() in ('Admin','Super Admin'));

create policy "dealer reads own sales" on public.sales
for select to authenticated
using (
  public.current_user_role() in ('Admin','Super Admin')
  or (public.current_user_role() = 'Dealer' and public.current_user_dealer_code() = sales.dealer_code)
);

create policy "admins manage sales" on public.sales
for all to authenticated
using (public.current_user_role() in ('Admin','Super Admin'))
with check (public.current_user_role() in ('Admin','Super Admin'));

create policy "dealers submit own claims" on public.sales
for insert to authenticated
with check (
  public.current_user_role() = 'Dealer'
  and public.current_user_dealer_code() = sales.dealer_code
  and (sales.submitted_by is null or sales.submitted_by = (select auth.uid()))
);

-- Jangan menambahkan service_role key ke aplikasi browser.
