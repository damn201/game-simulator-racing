# Teluk Nusa Racing

Game balap 3D dunia terbuka (Three.js / WebGL2), tersedia sebagai `.exe` Windows dan satu file HTML.

![Kampung nelayan](docs/screenshots/fishing.jpg)

| | |
|---|---|
| ![Musim semi](docs/screenshots/musim_semi.jpg) | ![Musim gugur](docs/screenshots/musim_gugur.jpg) |
| ![Musim dingin](docs/screenshots/musim_dingin.jpg) | ![Kabut pagi](docs/screenshots/kabut_pagi.jpg) |
| ![Neon malam](docs/screenshots/neon_malam.jpg) | ![Pegunungan tererosi](docs/screenshots/erosi_pegunungan.jpg) |

## Cara main

**Windows:** unduh [`dist/TelukNusaRacing.exe`](dist/TelukNusaRacing.exe), lalu klik dua kali. Portable, tanpa instalasi, tanpa internet. F11 atau Alt+Enter untuk layar penuh.
File ini belum ditandatangani, jadi Windows SmartScreen bisa muncul: pilih *More info* lalu *Run anyway*.
Saat pertama dibuka perlu beberapa detik untuk mengekstrak diri.

**Lainnya:** unduh `dist/TelukNusaRacing.html`, lalu buka dengan Chrome, Edge, atau Firefox terbaru.

Disarankan komputer dengan GPU.

| Tombol | Fungsi |
|---|---|
| W A S D / panah | Gas, rem/mundur, kemudi |
| Spasi | Drift (mengisi nitro) |
| Shift | Nitro |
| C | Ganti kamera (kejar, dekat, kap, drone) |
| T | Loncat waktu: pagi, siang, senja, malam |
| Y | Ganti musim |
| F3 | Statistik render |
| L | LOD & culling aktif / mati (untuk membandingkan) |
| M | Peta besar |
| 1-8 | Teleport: kota, desa, sawah, nelayan, pegunungan, pantai, gerbang tol, pom bensin |
| R | Kembali ke jalan |
| N | Suara |
| Esc / P | Jeda: kualitas, kecepatan jam, musim, lalu lintas, polisi |

Di layar sentuh, tombol muncul otomatis.

Mode: **Jelajah Bebas**, **Kejar-kejaran Polisi**, **Sirkuit Gunung & Tol** (sekitar 7 km), **Sprint Pesisir**, **Reli Hutan**, masing-masing melawan 3 rival.

## Lalu lintas dan polisi

- Mobil sipil (sedan, hatchback, angkot, pickup, truk) berjalan di lajur kiri mengikuti jaringan jalan, dan bisa ditabrak.
- Polisi berpatroli. Merusak benda, menabrak, atau ngebut di dekat patroli menaikkan bintang buronan (maksimal 3).
- Berhenti di dekat polisi membuatmu **tertangkap**. Menjauh cukup lama membuatmu **lolos** dan dapat bonus.

## Jam dan musim

Jam berjalan terus (satu hari 24 menit pada kecepatan normal). Matahari, bulan, langit, kabut, lampu kota, dan neon mengikuti jam.
Empat musim bergantian tiap hari permainan: bunga di musim semi, rumput menguning di musim panas, daun jingga dan merah di musim gugur, salju di musim dingin.

## Isi dunia

- Kota pesisir bergedung dan ruko, alun-alun
- Jalan tol, jalan aspal, jalan desa, jalan tanah, jembatan
- Pegunungan, tebing, hutan, danau, air terjun, sungai
- Desa rumah kayu, sawah berpetak, kampung nelayan dengan dermaga dan perahu, pantai
- **Bisa dihancurkan:** pohon kecil, pagar, pom bensin (pompa, tiang, toko, kanopi), gerbang tol (palang, gardu, atap), rumah kayu, rak jemur ikan

Palang tol terbuka sendiri bila didekati pelan, dan patah bila ditabrak kencang.

Peta dan mobil ("Nusa RS-5") adalah rancangan orisinal untuk proyek ini.

## Teknik grafis

| Fitur | Penerapan | Berkas |
|---|---|---|
| Heightmap erosion | 90 ribu tetesan air (hidrolik) + longsoran (termal) | `src/erosion.js` |
| Displacement | Petak batu dekat kamera dibagi 2 m dan digeser; gelombang laut Gerstner | `src/terrain.js`, `src/environment.js` |
| Procedural geometry, shape grammar | Gedung, ruko, rumah, gerbang | `src/buildings.js` |
| Procedural trees | Space colonization, pinus, palem | `src/vegetation.js` |
| Grass blades | Sampai 90 ribu bilah mengikuti kamera, tertiup angin dan rebah dilindas | `src/grass.js` |
| Instancing | Pohon, rumput, padi, batu, lampu, lalu lintas, puing | `src/vegetation.js`, `src/traffic.js` |
| Frustum culling, LOD | Dunia dipecah per petak; medan, pohon, dan mobil bertingkat | `src/lod.js` |
| Alpha-cut foliage | Kartu daun dengan alpha test + alpha-to-coverage | `src/vegetation.js` |
| Translucency / subsurface | Cahaya tembus daun, rumput, padi, dan puncak ombak | `src/vegetation.js`, `src/grass.js` |
| Tekstur PBR prosedural | Albedo, normal, roughness dari canvas | `src/textures.js` |
| Material berlapis | Medan 4 lapis, cat mobil clearcoat, tumpukan salju | `src/terrain.js`, `src/season.js` |
| Planar reflection, refraksi, busa | Air laut, sungai, danau | `src/environment.js`, `src/post.js` |
| Animated normals | Riak air dan arus sungai mengikuti aliran | `src/environment.js` |
| Kaustik | Dasar perairan dangkal | `src/terrain.js` |
| Atmospheric scattering, awan volumetrik | Hamburan analitik + ray marching | `src/environment.js` |
| Volumetric fog | Ray marching dengan bayangan matahari, cahaya lampu jalan dan lampu mobil | `src/post.js` |
| God rays | Berkas cahaya ruang layar | `src/post.js` |
| Soft shadows, ambient occlusion | PCF + SSAO | `src/main.js`, `src/post.js` |
| Emissive + bloom, motion blur | Neon, jendela, lampu; pasca-proses HDR | `src/buildings.js`, `src/post.js` |
| GPU particles | Debu, percikan, air terjun, daun gugur, salju, kunang-kunang | `src/particles.js` |
| Jam & musim | Kurva langit 24 jam, empat musim | `src/season.js` |

Pengaruh LOD dan culling pada jumlah segitiga per frame (diukur di browser headless):

| Lokasi | Mati | Aktif |
|---|---|---|
| Kota | 2,76 juta | 1,25 juta |
| Pegunungan | 2,38 juta | 1,37 juta |
| Desa | 7,31 juta | 2,76 juta |
| Pantai | 2,58 juta | 1,31 juta |

## Model 3D

| Berkas | Isi |
|---|---|
| `models/peta_teluk_nusa.glb` | Seluruh peta: medan, jalan, bangunan, vegetasi (1 unit = 1 meter) |
| `models/mobil_nusa_rs5.glb` | Mobil |
| `assets/textures/` | Tekstur mentah PNG/JPG |
| `docs/peta.png` | Peta tampak atas |

GLB peta memakai ekstensi `EXT_mesh_gpu_instancing`; gunakan penampil atau engine yang mendukungnya agar vegetasi muncul lengkap.
Efek waktu nyata (air, langit, awan, partikel) hanya ada di game, tidak ikut ke GLB.

## Membangun dari sumber

```bash
npm install
npm run build    # menghasilkan dist/TelukNusaRacing.html
npm run exe      # menghasilkan dist/TelukNusaRacing.exe (mengunduh Electron)
npm run export   # menghasilkan GLB dan tekstur (perlu Playwright + Chromium)
npm test         # uji muat di browser headless (perlu Playwright + Chromium)
```

## Batasan

- Tampilan semi-realistis: semua tekstur dibuat dengan kode, bukan foto.
- Diuji di browser headless dengan perender perangkat lunak. FPS di perangkat asli belum diukur; turunkan kualitas di menu Jeda bila berat (volumetric fog mati di kualitas Rendah).
- `.exe` dibuat di Linux dan **belum pernah dijalankan di Windows**. Versi desktopnya (Electron) sudah diuji terbuka di Linux.
- Suara dan kontrol sentuh belum diuji di perangkat asli.
- Fisika bergaya arcade.
