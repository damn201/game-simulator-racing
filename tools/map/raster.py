# Menjiplak warna tata guna lahan dari gambar peta DKI Jakarta menjadi raster kecil (src/jakarta-raster.js).
# Pakai: python3 -I tools/map/raster.py <gambar-peta.png> [pratinjau.png]
import sys, base64
from PIL import Image
import numpy as np

here = __file__.rsplit('/', 3)[0]
im = Image.open(sys.argv[1]).convert('RGB').resize((1800, 2647), Image.LANCZOS)
a = np.asarray(im).astype(np.int32)
R, G, B = a[..., 0], a[..., 1], a[..., 2]

def near(c, t):
    return ((R - c[0]) ** 2 + (G - c[1]) ** 2 + (B - c[2]) ** 2) < t * t

# 0 luar provinsi, 1 air, 2 kota, 3 industri, 4 taman, 5 sawah, 6 tambak, 7 gedung tinggi
cls = np.full(R.shape, 255, np.uint8)
cls[near((217, 229, 189), 14)] = 0
cls[near((253, 199, 165), 24)] = 2
cls[near((255, 247, 120), 26)] = 3
cls[near((130, 182, 76), 30)] = 4
cls[near((226, 241, 245), 13)] = 5
cls[near((196, 237, 253), 12)] = 1
cls[(R > 100) & (R < 185) & (G > 170) & (G < 236) & (B > G - 4)] = 6
cls[near((246, 112, 84), 22)] = 7

# inset, legenda, dan bingkai bukan bagian peta
cls[:600, :] = 1
cls[1975:, :545] = 0
cls[2262:, 1040:] = 0
cls[600:, :40] = 0
cls[600:, 1752:] = 0
cls[2420:, :] = 0

X0, Y0, STEP, W, H = -40, 420, 4, 460, 520
pad = np.full((3200, 2000), 0, np.uint8)
pad[:600, :] = 1
pad[:2647, 100:1900] = cls
pad[:600, :] = 1
counts = np.zeros((8, H, W), np.int32)
for c in range(8):
    m = (pad == c).astype(np.int32)
    sub = m[Y0:Y0 + H * STEP, 100 + X0:100 + X0 + W * STEP]
    counts[c] = sub.reshape(H, STEP, W, STEP).sum(axis=(1, 3))
g = np.where(counts.max(0) >= 5, counts.argmax(0), 255).astype(np.uint8)

def shift(m, dy, dx):
    return np.roll(np.roll(m, dy, 0), dx, 1)

def opening(m, n=1):
    for _ in range(n):
        m = m & shift(m, 0, 1) & shift(m, 0, -1) & shift(m, 1, 0) & shift(m, -1, 0)
    for _ in range(n):
        m = m | shift(m, 0, 1) | shift(m, 0, -1) | shift(m, 1, 0) | shift(m, -1, 0)
    return m

# garis tipis (jalan berwarna, kanal) dibuang; sungai digambar ulang sebagai vektor
for c in (7, 3, 4, 6):
    m = g == c
    g[m & ~opening(m)] = 255
w = g == 1
g[w & ~opening(w)] = 255

def fill(g):
    while (g == 255).any():
        unk = g == 255
        votes = np.zeros((8, H, W), np.int16)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            s = shift(g, dy, dx)
            for c in range(8):
                votes[c] += s == c
        ok = unk & (votes.max(0) > 0)
        g[ok] = votes.argmax(0)[ok]
    return g

g = fill(g)
# perataan: suara terbanyak 3x3
votes = np.zeros((8, H, W), np.float32)
for dy in (-1, 0, 1):
    for dx in (-1, 0, 1):
        s = shift(g, dy, dx)
        for c in range(8):
            votes[c] += (s == c) * (1.5 if (dx, dy) == (0, 0) else 1)
g = votes.argmax(0).astype(np.uint8)

# RLE: (kelas, panjang-1)
flat = g.reshape(-1)
out = bytearray()
i = 0
while i < flat.size:
    j = i + 1
    while j < flat.size and flat[j] == flat[i] and j - i < 256:
        j += 1
    out += bytes((int(flat[i]), j - i - 1))
    i = j
js = ('// Dibuat oleh tools/map/raster.py dari gambar peta DKI Jakarta. Jangan disunting manual.\n'
      f'export const RASTER = {{ x0: {X0}, y0: {Y0}, step: {STEP}, w: {W}, h: {H},\n'
      f"  rle: '{base64.b64encode(bytes(out)).decode()}' }};\n")
open(here + '/src/jakarta-raster.js', 'w').write(js)
pal = np.array([(200, 214, 170), (90, 160, 210), (235, 180, 150), (240, 220, 80), (80, 150, 60), (210, 235, 225), (80, 180, 190), (200, 60, 50)], np.uint8)
if len(sys.argv) > 2:
    Image.fromarray(pal[g]).resize((W * 2, H * 2), Image.NEAREST).save(sys.argv[2])
print(len(out), np.bincount(g.reshape(-1), minlength=8).tolist())
