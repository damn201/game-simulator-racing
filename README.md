# Teluk Nusa Racing

Game balap 3D dunia terbuka yang berjalan di browser (Three.js / WebGL2).

![Kampung nelayan](docs/screenshots/fishing.jpg)

## Cara main

Unduh `dist/TelukNusaRacing.html`, lalu buka dengan Chrome, Edge, atau Firefox terbaru.
Satu file, tanpa instalasi, tanpa internet. Disarankan komputer dengan GPU.

| Tombol | Fungsi |
|---|---|
| W A S D / panah | Gas, rem/mundur, kemudi |
| Spasi | Drift (mengisi nitro) |
| Shift | Nitro |
| C | Ganti kamera (kejar, dekat, kap, drone) |
| T | Siang / senja / malam |
| M | Peta besar |
| 1-8 | Teleport: kota, desa, sawah, nelayan, pegunungan, pantai, gerbang tol, pom bensin |
| R | Kembali ke jalan |
| N | Suara |
| Esc / P | Jeda, pilihan kualitas grafis |

Di layar sentuh, tombol muncul otomatis.

Mode: **Jelajah Bebas**, **Sirkuit Gunung & Tol** (sekitar 7 km), **Sprint Pesisir**, **Reli Hutan**, masing-masing melawan 3 rival.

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
| Procedural geometry, shape grammar | Gedung, ruko, rumah, gerbang | `src/buildings.js` |
| Space colonization | Percabangan pohon daun lebar | `src/vegetation.js` |
| Instancing + LOD | Pohon, rumput, padi, batu, lampu, puing | `src/vegetation.js` |
| Tekstur PBR prosedural | Albedo, normal, roughness dari canvas | `src/textures.js` |
| Material berlapis | Medan 4 lapis, cat mobil clearcoat | `src/terrain.js`, `src/car.js` |
| Refleksi planar, refraksi, busa | Air laut, sungai, sawah | `src/environment.js`, `src/post.js` |
| Kaustik | Dasar perairan dangkal | `src/terrain.js` |
| Atmospheric scattering, awan volumetrik | Hamburan analitik + ray marching | `src/environment.js` |
| Volumetric light | God rays ruang layar, kerucut lampu jalan | `src/post.js`, `src/props.js` |
| Soft shadows, ambient occlusion | PCF + SSAO | `src/main.js`, `src/post.js` |
| Emissive bloom, motion blur | Pasca-proses HDR | `src/post.js` |
| GPU particles | Debu, asap, percikan, air terjun, daun, kunang-kunang | `src/particles.js` |
| Translucency | Cahaya tembus daun, rumput, padi | `src/vegetation.js` |
| Animasi prosedural | Angin, perahu, burung, palang tol | `src/props.js` |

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
npm run export   # menghasilkan GLB dan tekstur (perlu Playwright + Chromium)
npm test         # uji muat di browser headless (perlu Playwright + Chromium)
```

## Batasan

- Tampilan semi-realistis: semua tekstur dibuat dengan kode, bukan foto.
- Diuji di browser headless dengan perender perangkat lunak. FPS di perangkat asli belum diukur; turunkan kualitas di menu Jeda bila berat.
- Fisika bergaya arcade.
