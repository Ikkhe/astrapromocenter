# AstraPromoCenter — starter integrasi Supabase

Portal internal untuk informasi program promosi Honda dan monitoring realisasi klaim. Aplikasi menggunakan Next.js 15 App Router dan Supabase Auth/Postgres.

## Persiapan lokal
1. Install Node.js LTS.
2. Jalankan `npm install`.
3. Salin `.env.example` menjadi `.env.local`.
4. Isi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dari Supabase > Connect.
5. Jalankan seluruh isi `supabase/schema.sql` melalui Supabase Dashboard > SQL Editor > New query > Run. Skrip dapat dijalankan ulang untuk memperbarui kebijakan akses.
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

## Alert Claim
- Dashboard memiliki sidebar untuk Alert Claim, Monitoring Claim, dan Syarat Ketentuan Claim. Admin/Super Admin memperbarui data melalui impor monitoring dan editor panduan; Ringkasan Alert dapat difilter dengan dealer, bulan, dan tahun.
- Dashboard membaca data unit dari tabel `sales`. H+1 dihitung dari tanggal BAST ditambah satu hari kalender, termasuk akhir pekan dan hari libur.
- Kategori monitoring: Claim H+1 (klaim pada atau sebelum tanggal BAST + 1), Belum Klaim, Rejected, Overdue (belum klaim setelah tanggal BAST + 1), dan Claim di luar H+1. Rejected memakai nilai sumber `claim_result`; aplikasi tidak membuat status approval tambahan.
- Dealer mendapat reminder di dashboard untuk unit tanpa `claim_date` yang masih dalam tenggat atau melewati batas H+1. Reminder muncul otomatis ketika dashboard dibuka dan data dimuat.
- Syarat dan ketentuan klaim serta dokumen pendukung disimpan pada record promo di Supabase. Admin/Super Admin memperbarui panduan dari dashboard; dealer dapat membacanya untuk promo yang dipublikasikan, termasuk saat PIC atau perangkat berganti.
- Menu Syarat Ketentuan Klaim menyediakan topik tujuan, periode, unit yang memenuhi syarat, batas pengajuan, daftar dokumen SCP/Direct Gift AHM/Non AHM, dan prosedur STAR. Isinya disimpan per promo pada kolom `claim_guidelines` dan harus merujuk ke SK Program yang berlaku.
- Isi awal panduan Papua mencakup tujuan peningkatan utilisasi dan efektivitas program, periode bulanan, kriteria unit/area/periode, batas H+1 kalender, daftar dokumen, dan empat langkah pengajuan melalui STAR. Admin/Super Admin perlu menyimpan isian untuk tiap promo agar tersimpan di database.
- Admin/Super Admin dapat mengimpor Excel/CSV dengan kolom `dealer_name`, `dealer_code`, `billing_date`, `customer_name`, `motorcycle_type`, `engine_no`, dan `bast_date`. Header SSU seperti `Nama Dealer`, `Kode Dealer`, `Tanggal Billing`, `Nama Customer`, `Tipe Motor`, `No Mesin`, `Info Program`, dan `Tgl BSTK` didukung; `Tgl BSTK` dipakai sebagai BAST. `Info Program` menjadi `promo_code` jika Kode Promo tidak tersedia; kode promo yang belum ada dibuat otomatis sebagai promo draft. `claim_date` dan `claim_result` opsional dan tetap kosong jika tidak ada di sumber. H+1 dan H+5 dihitung dari BAST berdasarkan hari kalender.
- Ekspor Excel memuat hasil monitoring sesuai filter dan rekap per dealer.
- Tombol Alert Claim Auto membuat reminder in-app untuk dealer pada unit Belum Klaim, Rejected, dan Overdue. Dealer melihat reminder pada dashboard setelah login. Fitur ini tidak mengirim email/push.

Setelah mengubah `supabase/schema.sql`, jalankan ulang seluruh berkas di SQL Editor supaya struktur tabel dan policy sesuai versi aplikasi.

## Deployment
Push kode ke GitHub, import repository ke Vercel, lalu isi environment variables yang sama. Tambahkan domain `astrapromocenter.my.id` di Vercel dan salin record DNS yang Vercel tampilkan ke pengelola DNS Mydomainesia. Jangan menebak record DNS.
