# AstraPromoCenter — starter integrasi Supabase

Portal internal untuk informasi program promo Honda dan monitoring klaim. Starter menggunakan Next.js 15 App Router, Supabase Auth, dan Supabase Postgres.

## Persiapan lokal
1. Install Node.js LTS.
2. Jalankan `npm install`.
3. Salin `.env.example` menjadi `.env.local`.
4. Isi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dari Supabase > Connect.
5. Jalankan isi `supabase/schema.sql` melalui Supabase Dashboard > SQL Editor > New query > Run.
6. Jalankan `npm run dev`.

## Login dan akun
- Login memakai Supabase Auth email/password.
- Buat akun pengguna dari Supabase Dashboard > Authentication > Users (Add user).
- Trigger database membuat profil awal dengan role `Dealer`.
- Untuk membuat Super Admin pertama, setelah user dibuat, jalankan SQL berikut dengan UUID user yang benar:

```sql
update public.profiles
set full_name = 'Nama Pengelola', role = 'Super Admin', dealer_code = null
where id = 'UUID_USER_DARI_AUTH_USERS';
```

- Buat user Admin/Dealer melalui Authentication > Users. Untuk Dealer, isi kode dealer melalui Table Editor > profiles setelah user dibuat. Jangan beri akses admin kepada dealer.
- Pembuatan akun dealer dan administrasi pengguna dari dashboard aplikasi belum diimplementasikan pada starter ini.

## Hak akses dasar
- Super Admin/Admin: membaca profil dan mengelola promo serta transaksi.
- Dealer: membaca promo yang dipublikasikan dan transaksi yang dealer_code-nya sama dengan kode pada profilnya.
- RLS aktif pada ketiga tabel. Uji kebijakan dengan akun uji sebelum memakai data operasional.

## Status fitur
Beranda membaca promo dengan `is_published = true`. Dashboard membaca transaksi dari tabel `sales` sesuai RLS. Admin dan Super Admin dapat mengimpor Excel/CSV ke `sales` (upsert `chassis` + `promo_code`; kode promo harus sudah ada). CRUD promo dari aplikasi, manajemen akun, audit log, dan pengujian keamanan produksi masih perlu dikembangkan. Jangan unggah nomor rangka atau data pelanggan nyata sebelum persetujuan dan pemeriksaan keamanan perusahaan.

Setelah mengubah `supabase/schema.sql`, jalankan ulang berkas itu di SQL Editor supaya policy baca anon untuk promo terbit aktif.

## Deployment
Push kode ke GitHub, import repository ke Vercel, lalu isi environment variables yang sama. Tambahkan domain `astrapromocenter.my.id` di Vercel dan salin record DNS yang Vercel tampilkan ke pengelola DNS Mydomainesia. Jangan menebak record DNS.
