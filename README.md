# AstraPromoCenter — starter integrasi Supabase

Portal internal untuk informasi program promosi Honda, pengajuan dan approval klaim, serta monitoring realisasi. Aplikasi menggunakan Next.js 15 App Router dan Supabase Auth/Postgres.

## Persiapan lokal
1. Install Node.js LTS.
2. Jalankan `npm install`.
3. Salin `.env.example` menjadi `.env.local`.
4. Isi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dari Supabase > Connect.
5. Jalankan seluruh isi `supabase/schema.sql` melalui Supabase Dashboard > SQL Editor > New query > Run. Skrip dapat dijalankan ulang untuk menambahkan kolom klaim dan memperbarui kebijakan akses.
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
- Pembuatan akun pengguna dilakukan melalui Supabase Dashboard > Authentication > Users.

## Hak akses dasar
- Super Admin/Admin: membaca profil dan mengelola promo serta transaksi.
- Dealer: membaca promo yang dipublikasikan dan transaksi yang dealer_code-nya sama dengan kode pada profilnya.
- RLS aktif pada ketiga tabel. Uji kebijakan dengan akun uji sebelum memakai data operasional.

## Status fitur
Admin/Super Admin dapat membuat program promo dan mengubah status publikasi dari dashboard. Dealer mengajukan klaim menggunakan kode dealer pada profilnya. Admin/Super Admin menyetujui atau menolak klaim; keputusan dan waktu pemeriksaan tersimpan. Dashboard merangkum status klaim, keterlambatan, kategori H+1, dan realisasi program.

Admin/Super Admin dapat mengimpor Excel/CSV dengan kolom wajib `chassis`, `dealer_code`, `promo_code`, `bast_date`, dan `promo_deadline`. Kolom `claim_date`, `claim_result`, dan `status` opsional. Kode promo harus sudah dibuat. Ekspor Excel memuat daftar klaim, rekap dealer, dan rekap promo. Sebelum memakai data operasional, tinjau kebijakan akses dengan akun uji dan persetujuan perusahaan.

Setelah mengubah `supabase/schema.sql`, jalankan ulang seluruh berkas di SQL Editor supaya struktur tabel dan policy sesuai versi aplikasi.

## Deployment
Push kode ke GitHub, import repository ke Vercel, lalu isi environment variables yang sama. Tambahkan domain `astrapromocenter.my.id` di Vercel dan salin record DNS yang Vercel tampilkan ke pengelola DNS Mydomainesia. Jangan menebak record DNS.
