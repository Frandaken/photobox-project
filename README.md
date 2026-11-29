# Photobox — Bilik Foto Instan Self-Hosted & Kiosk

Aplikasi photobox interaktif berbasis web (React + Vite + Node/Express) yang dirancang untuk bilik foto (photobox), event, atau studio mandiri, dengan integrasi penyimpanan ke Nextcloud / NAS, kustomisasi layout & background, dekorasi stiker, serta panel admin yang aman.

---

## Alur Penggunaan Sesi

```
Idle (Layar Depan + Floating Bubbles) -> Pilih Layout -> Pilih Background -> Sesi Foto (Maks 15 foto / kustom) 
     -> Pilih Foto Terbaik (Retake / Foto Ulang) -> Overlay Stiker -> Salinan Digital & Upload NAS -> Done (Cetak / Selesai)
```

Ikon gembok admin di pojok kanan atas selalu tersedia di semua layar untuk pengelolaan pengaturan, layout, background, dan status koneksi NAS.

---

## Fitur Utama

1. **Format Penamaan File NAS / Nextcloud Otomatis**:
   - Format: `[admin-booth-name]_[ddmmyy]_[HHmmss]` (menggunakan format 24 jam WIB).
   - Spasi pada nama booth tetap dipertahankan dengan aman.
2. **Batas Maksimal Foto (Admin Settings)**:
   - Dapat dikonfigurasi melalui Admin Panel (0 = tak terhingga, 1 = 1 foto, dst., default 15 foto).
3. **Idle Timeout & Timer Pill**:
   - Hitung mundur timeout (default 150 detik) tertera sebagai pill kecil di dalam tombol "Kembali ke awal" di kanan atas.
   - Timer otomatis direset pada setiap interaksi pengguna.
4. **Optimasi Perangkat Lambat (Slow-Hardware & GPU Friendly)**:
   - Efek partikel gelembung (bubbles) pada layar idle menggunakan HTML `<canvas>` ringan (~18 FPS, sprite offscreen pre-rendered, tanpa efek blur atau box-shadow berat).
   - Otomatis statis tanpa animasi saat `prefers-reduced-motion` aktif atau saat tab disembunyikan.
5. **Panel Admin Terproteksi PIN**:
   - Kelola nama booth, logo, batas foto, layout bingkai, background, dan cek status koneksi penyimpanan NAS/Nextcloud.

---

## Struktur Proyek

```
src/                      -> Frontend React (Vite)
  components/             -> Komponen modular per tahap (IdleScreen, PhotoSession, SelectBest, StickerOverlay, dll.)
  utils/                  -> Kompositor gambar, logger, helper
backend/                  -> Node/Express server & SMB/Nextcloud uploader
server.ts                 -> Full-stack integration entry point (Express + Vite middleware)
docker-compose.yml        -> Setup Docker untuk deployment mandiri
```

---

## Menjalankan di Development

Pastikan [Node.js](https://nodejs.org) versi 20+ terinstal.

1. Install dependensi:
   ```bash
   npm install
   ```
2. Jalankan server development (full-stack):
   ```bash
   npm run dev
   ```
3. Buka `http://localhost:3000`.

---

## Konfigurasi Admin & Penyimpanan

- **Admin PIN**: Dapat diatur melalui variabel environment atau Admin Panel.
- **Batas Foto**: Diatur melalui Admin Panel (0 sampai tak terhingga).
- **Nama Booth**: Dapat diubah di Admin Panel dan otomatis digunakan dalam penamaan file hasil foto ke NAS/Nextcloud.
