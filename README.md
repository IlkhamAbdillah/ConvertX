![ConvertX](images/logo.png)

# ConvertX (personal)

Fork pribadi dari [C4illin/ConvertX](https://github.com/C4illin/ConvertX): web UI lokal untuk **satu
pengguna**, tanpa login dan tanpa database, yang

- **mengonversi file** dengan semua converter bawaan ConvertX, hasilnya langsung ke satu folder,
- **membaca PDF yang teksnya berupa gambar** (scan, screenshot, font rusak) dengan OCR, ke Markdown
  atau ke PDF yang bisa dicari, dan
- **mengunduh audio/video dari URL** (yt-dlp) sebagai **MP3** atau **MP4** dengan pilihan resolusi.

Hasil tidak pernah menimpa file yang sudah ada: nama yang sudah dipakai menjadi `nama (1).ext`.
Konversi yang gagal tidak meninggalkan file apa pun di folder hasil.

## Menjalankan

Butuh Docker. Di Windows + WSL2 (Docker Engine di dalam WSL):

```bash
docker compose up -d --build
```

Lalu buka <http://localhost:3000>. Port hanya di-bind ke `127.0.0.1` karena tidak ada login: jangan
dibuka ke jaringan.

Build pertama lama (± 850 MB paket Debian: LibreOffice, Calibre, TeX Live, …). Build berikutnya
memakai cache.

### Folder hasil

Diatur di `compose.yaml`:

| Fungsi         | Di host (WSL)                                          | Di container     |
| -------------- | ------------------------------------------------------ | ---------------- |
| Hasil konversi | `/mnt/c/Users/ilham/OneDrive/Documents/Tools/ConvertX` | `/out/convert`   |
| Hasil download | `/mnt/c/Users/ilham/Downloads`                         | `/out/downloads` |

Folder ini tidak pernah di-chown oleh container.

### Environment variables

| Nama                                 | Default                   | Keterangan                                                            |
| ------------------------------------ | ------------------------- | --------------------------------------------------------------------- |
| `CONVERT_OUTPUT_DIR`                 | `/out/convert` (Docker)   | Folder hasil konversi                                                 |
| `DOWNLOAD_OUTPUT_DIR`                | `/out/downloads` (Docker) | Folder hasil download                                                 |
| `CONVERT_OUTPUT_LABEL`               | = `CONVERT_OUTPUT_DIR`    | Path yang ditampilkan di UI (mis. path Windows)                       |
| `DOWNLOAD_OUTPUT_LABEL`              | = `DOWNLOAD_OUTPUT_DIR`   | Path yang ditampilkan di UI                                           |
| `WORK_DIR`                           | `/tmp/convertx-work`      | Folder kerja sementara (upload, proses); dibersihkan setelah tiap job |
| `MAX_CONVERT_PROCESS`                | `0` (tanpa batas)         | Jumlah konversi yang berjalan bersamaan dalam satu job                |
| `OCR_LANGUAGES`                      | `ind+eng+jpn`             | Bahasa OCR (Tesseract), digabung dengan `+`                           |
| `YTDLP_PATH`                         | `/opt/yt-dlp/yt-dlp`      | Lokasi yt-dlp                                                         |
| `FFMPEG_ARGS` / `FFMPEG_OUTPUT_ARGS` |                           | Argumen tambahan ffmpeg untuk input/output, mis. `-hwaccel vaapi`     |
| `PUID` / `PGID` / `UMASK`            | `1000` / `1000` / `002`   | User yang menjalankan aplikasi                                        |
| `TZ`                                 | `Asia/Jakarta`            | Zona waktu                                                            |
| `PORT`                               | `3000`                    | Port di dalam container                                               |

Build argument `DEBIAN_MIRROR` (di `compose.yaml`, bagian `build.args`) memilih mirror Debian untuk
build. Default `deb.debian.org`; di sini dipakai `kartolo.sby.datautama.net.id` karena jauh lebih
cepat dari jaringan lokal.

## yt-dlp

- Dipasang sebagai binary standalone di `/opt/yt-dlp`, ditambah Deno (dibutuhkan untuk YouTube).
- Tombol **Update** di pojok kanan atas UI menjalankan `yt-dlp --update-to stable|nightly`. Coba
  `nightly` kalau sebuah situs baru berubah dan versi stable belum bisa.
- Hasil update berlaku sampai container dibuat ulang; `docker compose up -d --build` selalu
  mengambil versi terbaru.
- Hanya video di link yang diunduh, bukan seluruh playlist. Unduh hanya konten yang memang boleh
  diunduh.

## OCR (PDF bergambar)

Converter **ocr** (diadaptasi dari mesin `pdf2md` di `~/tools/pdf2md`) muncul di daftar format saat memilih PDF:

- **md**: teks PDF sebagai Markdown.
- **pdf**: PDF yang sama, ditambah lapisan teks yang bisa dicari dan disalin.

Cara kerja: `ocrmypdf --skip-text` meng-OCR hanya halaman yang belum punya teks, lalu MarkItDown
membacanya. Kalau teks bawaan PDF ternyata rusak (`(cid:N)`, font tanpa encoding), semua halaman di-OCR
ulang (`--force-ocr`) dan job diberi catatan "full-page OCR". Bahasa: Indonesia, Inggris, Jepang
(`OCR_LANGUAGES`). OCR butuh waktu: hitungan detik sampai menit per halaman.

## API

UI memakai API ini; bisa juga dipanggil langsung.

| Endpoint                       | Keterangan                                                   |
| ------------------------------ | ------------------------------------------------------------ |
| `GET  /api/config`             | Label folder hasil                                           |
| `GET  /api/targets?file=x.png` | Format tujuan per converter (`?ext=png` juga bisa)           |
| `POST /api/convert`            | multipart: `files` (1+), `target`, `converter` → `{ jobId }` |
| `POST /api/download`           | JSON `{ url, format: "mp3"\|"mp4", quality? }` → `{ jobId }` |
| `GET  /api/jobs`               | Job selama server menyala (terbaru dulu)                     |
| `GET  /api/jobs/:id/events`    | Progres live (server-sent events)                            |
| `POST /api/jobs/:id/cancel`    | Batalkan download yang sedang berjalan                       |
| `GET  /api/ytdlp/version`      | Versi yt-dlp                                                 |
| `POST /api/ytdlp/update`       | JSON `{ channel?: "stable"\|"nightly" }`                     |
| `GET  /healthcheck`            | `{ status: "ok" }`                                           |

Contoh:

```bash
curl -F files=@foto.heic -F target=jpeg -F converter=vips localhost:3000/api/convert
curl -H 'content-type: application/json' \
  -d '{"url":"https://…","format":"mp4","quality":"1080"}' localhost:3000/api/download
```

## Converter

| Converter                                                       | Use case            | Converts from | Converts to |
| --------------------------------------------------------------- | ------------------- | ------------- | ----------- |
| [Inkscape](https://inkscape.org/)                               | Vector images       | 7             | 17          |
| [libjxl](https://github.com/libjxl/libjxl)                      | JPEG XL             | 11            | 11          |
| [resvg](https://github.com/RazrFalcon/resvg)                    | SVG                 | 1             | 1           |
| [Vips](https://github.com/libvips/libvips)                      | Images              | 45            | 23          |
| [libheif](https://github.com/strukturag/libheif)                | HEIF                | 2             | 4           |
| [XeLaTeX](https://tug.org/xetex/)                               | LaTeX               | 1             | 1           |
| [Calibre](https://calibre-ebook.com/)                           | E-books             | 26            | 19          |
| [LibreOffice](https://www.libreoffice.org/)                     | Documents           | 41            | 22          |
| [Oxi](https://github.com/Ryujiyasu/oxi)                         | Word documents      | 3             | 2           |
| [Dasel](https://github.com/TomWright/dasel)                     | Data Files          | 5             | 4           |
| [DjVuLibre](https://djvu.sourceforge.net/)                      | Documents           | 2             | 2           |
| [Pandoc](https://pandoc.org/)                                   | Documents           | 43            | 65          |
| [msgconvert](https://github.com/mvz/email-outlook-message-perl) | Outlook             | 1             | 1           |
| VCF to CSV                                                      | Contacts            | 1             | 1           |
| [dvisvgm](https://dvisvgm.de/)                                  | Vector images       | 4             | 2           |
| [ImageMagick](https://imagemagick.org/)                         | Images              | 245           | 183         |
| [GraphicsMagick](http://www.graphicsmagick.org/)                | Images              | 167           | 130         |
| [Assimp](https://github.com/assimp/assimp)                      | 3D Assets           | 77            | 23          |
| [FFmpeg](https://ffmpeg.org/)                                   | Video               | ~472          | ~199        |
| [Potrace](https://potrace.sourceforge.net/)                     | Raster to vector    | 4             | 11          |
| [VTracer](https://github.com/visioncortex/vtracer)              | Raster to vector    | 8             | 1           |
| [Markitdown](https://github.com/microsoft/markitdown)           | Documents           | 6             | 1           |
| [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF) + Tesseract    | PDF bergambar (OCR) | 1             | 2           |
| [pdftops](https://poppler.freedesktop.org/)                     | Documents           | 1             | 2           |

## Development

```bash
bun install
bun run dev    # server + client dengan watch, http://localhost:3000
bun test       # unit test (tool converter dan yt-dlp tidak perlu terpasang)
bun run lint   # butuh Bun versi di .bun-version (bun upgrade)
```

Tanpa Docker, hasil ditulis ke `./data/convert` dan `./data/downloads`.

Integration test (mengonversi file sungguhan, di dalam Docker):

```bash
docker build --target test --build-arg DEBIAN_MIRROR=http://kartolo.sby.datautama.net.id/debian -t convertx:test .
bun run test:integration:run
```

### Masalah yang pernah muncul

- **`docker-credential-desktop.exe: exec format error`** saat build: WSL tidak bisa menjalankan
  program Windows (interop hilang), sedangkan `~/.docker/config.json` berisi
  `"credsStore": "desktop.exe"`. Perbaiki interop:

  ```bash
  sudo sh -c 'echo :WSLInterop:M::MZ::/init:PF > /proc/sys/fs/binfmt_misc/register'
  echo ':WSLInterop:M::MZ::/init:PF' | sudo tee /usr/lib/binfmt.d/WSLInterop.conf
  ```

- **Build gagal `Connection timed out`** saat mengunduh paket Debian: ganti `DEBIAN_MIRROR` di
  `compose.yaml`.

## Lisensi dan kredit

Berbasis [ConvertX](https://github.com/C4illin/ConvertX) oleh C4illin dan kontributornya, dengan lisensi
[AGPL-3.0](LICENSE). Fork ini memakai lisensi yang sama.
