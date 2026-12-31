# Obrolin

Aplikasi chat dengan akun, server, channel, dan pesan real-time, dibungkus jadi APK Android.
Nama "Obrolin" hanya nama sementara. Ganti sebelum dirilis (lihat bagian "Ganti nama" di bawah).

## Isi folder

- `server/index.js`: backend Node.js (Express + Socket.IO + SQLite bawaan Node)
- `www/index.html`: aplikasi web. Inilah yang dibungkus menjadi APK.
- `android/`: proyek Android Studio hasil Capacitor
- `capacitor.config.json`: nama dan ID aplikasi


## Cara tanpa laptop (hanya HP)

Anda perlu akun GitHub dan akun di layanan hosting gratis (misalnya Render, Railway, atau Fly.io). Saya tidak bisa membuat akun untuk Anda.

1. **Upload folder ini ke GitHub.** Buat repo baru (misalnya `obrolin`) lalu upload semua file, termasuk folder `.github` dan `android`. Di HP, pakai situs github.com atau aplikasi GitHub, pilih "Upload files". Jika ada folder yang tidak terbawa, unggah ulang per folder.
2. **Build APK otomatis.** Buka tab Actions di repo, pilih "Build APK", lalu "Run workflow". Setelah selesai (sekitar 5-10 menit), buka hasilnya dan unduh `obrolin-debug-apk`. Di dalamnya ada file APK. Pasang di HP (izinkan "pasang dari sumber tidak dikenal").
3. **Jalankan server.** Di layanan hosting (Render, Railway, atau Fly.io), buat layanan baru dari repo GitHub tadi. Layanan itu akan memakai `Dockerfile`. Tambahkan variabel `OBROLIN_SECRET` berisi string acak panjang. Tambahkan juga disk persisten di `/data` supaya data tidak hilang. Layanan itu akan memberi alamat `https://...`.
4. **Pakai aplikasinya.** Buka APK, isi alamat server dari langkah 3 di layar masuk, lalu buat akun.

Catatan: APK debug hanya untuk uji coba. Untuk Play Store, perlu keystore dan build rilis.

## 1. Jalankan server

Butuh Node.js 22.13 atau lebih baru.

```bash
npm install
OBROLIN_SECRET="isi-string-acak-panjang" npm start
```

Buka http://localhost:3000 di browser untuk mencoba.

Penting untuk produksi:
- Set `OBROLIN_SECRET` ke string acak yang panjang. Tanpa ini, semua sesi hilang setiap server restart.
- Jalankan di belakang HTTPS (misalnya Caddy, Nginx, atau layanan hosting yang sudah memberi HTTPS). APK hanya mau memakai alamat `https://`.
- Token di sini sederhana. Untuk produksi, ganti dengan JWT beserta masa berlaku.

## 2. Bangun APK

Di komputer yang sudah ada Android Studio:

1. Jalankan `npm install` lalu `npx cap sync android`.
2. Buka folder `android/` di Android Studio.
3. Build > Build Bundle(s) / APK(s) > Build APK(s). Hasilnya ada di `android/app/build/outputs/apk/debug/`.
4. Pasang APK di HP. Untuk rilis ke Play Store, buat keystore dan pilih Build > Generate Signed Bundle.

Saat pertama dibuka, isi kolom "Alamat server" di layar masuk, misalnya `https://obrolin.contoh.com`.

## 3. Ganti nama dan ID

- Nama tampilan: `capacitor.config.json` (`appName`) dan `<title>` di `www/index.html`.
- ID aplikasi: `appId` di `capacitor.config.json`, lalu jalankan ulang `npx cap sync android`.
- Pilih nama yang belum dipakai orang lain, dan cek merek dagang sebelum rilis.

## Yang belum ada (langkah berikutnya)

- Voice channel (WebRTC)
- Notifikasi push
- Upload gambar
- Edit atau hapus pesan, dan kelola anggota
- Reset kata sandi dan verifikasi email
