![ConvertX](images/logo.png)

# ConvertX (personal)

Fork pribadi dari [C4illin/ConvertX](https://github.com/C4illin/ConvertX): web UI lokal untuk **satu
pengguna**, tanpa login dan tanpa database, yang

- **mengonversi file** dengan semua converter bawaan ConvertX, hasilnya langsung ke satu folder,
- **membaca PDF yang teksnya berupa gambar** (scan, screenshot, font rusak) dengan OCR, ke Markdown
  atau ke PDF yang bisa dicari,
- **membaca slide dan diagram dengan AI vision** (Ollama di PC ini atau Amazon Bedrock) ke Markdown,
  dan
- **mengunduh audio/video dari URL** (yt-dlp) sebagai **MP3** atau **MP4** dengan pilihan resolusi.

Halaman awal berisi kategori (Dokumen, Gambar, Audio, Video, Data, Lainnya, Download dari URL).
Tiap kategori membuka workspace tiga panel: daftar file di kiri, pratinjau file asli di tengah,
pilihan format dan pratinjau hasil di kanan. Format yang tidak bisa dibuka browser (Word, PowerPoint,
e-book, HEIC, RAW, …) dipratinjau lewat PDF/PNG buatan server. Markdown dirender (pandoc, rumus
ikut tampil) dan LaTeX dikompilasi ke PDF (XeLaTeX, error ditampilkan per baris); tombol
**Tampilan | Kode** menukar dengan sumbernya. Konversi Markdown ke PDF/HTML/LaTeX dan LaTeX ke PDF memakai
render yang sama (engine **Seperti pratinjau**), jadi hasilnya sama dengan pratinjau. File yang diunggah disimpan sementara
di server (sampai dihapus, 24 jam, atau restart) supaya bisa dikonversi berkali-kali.

Hasil tidak pernah menimpa file yang sudah ada: nama yang sudah dipakai menjadi `nama (1).ext`.
Konversi yang gagal tidak meninggalkan file apa pun di folder hasil.

## Menjalankan

Butuh Docker. Di Windows + WSL2 (Docker Engine di dalam WSL):

```bash
docker compose up -d --build
```

Lalu buka <http://localhost:3000>. Container memakai jaringan host (`network_mode: host`) supaya bisa
memanggil Ollama di `localhost` Windows, dan server hanya mendengarkan `127.0.0.1`
(`BIND_ADDRESS`) karena tidak ada login: jangan dibuka ke jaringan.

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

| Nama                                 | Default                                     | Keterangan                                                               |
| ------------------------------------ | ------------------------------------------- | ------------------------------------------------------------------------ |
| `CONVERT_OUTPUT_DIR`                 | `/out/convert` (Docker)                     | Folder hasil konversi                                                    |
| `DOWNLOAD_OUTPUT_DIR`                | `/out/downloads` (Docker)                   | Folder hasil download                                                    |
| `CONVERT_OUTPUT_LABEL`               | = `CONVERT_OUTPUT_DIR`                      | Path yang ditampilkan di UI (mis. path Windows)                          |
| `DOWNLOAD_OUTPUT_LABEL`              | = `DOWNLOAD_OUTPUT_DIR`                     | Path yang ditampilkan di UI                                              |
| `WORK_DIR`                           | `/tmp/convertx-work`                        | Folder kerja sementara (upload, proses); dibersihkan setelah tiap job    |
| `MAX_CONVERT_PROCESS`                | `0` (tanpa batas)                           | Jumlah konversi yang berjalan bersamaan dalam satu job                   |
| `OCR_LANGUAGES`                      | `ind+eng+jpn`                               | Bahasa OCR (Tesseract), digabung dengan `+`                              |
| `PDF_PAGE_DPI`                       | `150`                                       | Resolusi gambar saat PDF dikonversi ke PNG/JPG/TIFF (converter pdfpages) |
| `SMART_MODEL`                        | `qwen3.5:9b`                                | Model vision Ollama, atau `bedrock:<model id>` untuk Amazon Bedrock      |
| `OLLAMA_URL`                         | `http://127.0.0.1:11434`                    | Alamat Ollama                                                            |
| `BEDROCK_REGION`                     | `us-east-1`                                 | Region Bedrock                                                           |
| `BEDROCK_API_KEY_FILE`               |                                             | File berisi API key Bedrock (atau isi `AWS_BEARER_TOKEN_BEDROCK`)        |
| `SMART_PYTHON` / `SMART_ENGINE`      | venv MarkItDown / `engines/pdf2md-smart.py` | Python dan script mesin smart                                            |
| `YTDLP_PATH`                         | `/opt/yt-dlp/yt-dlp`                        | Lokasi yt-dlp                                                            |
| `FFMPEG_ARGS` / `FFMPEG_OUTPUT_ARGS` |                                             | Argumen tambahan ffmpeg untuk input/output, mis. `-hwaccel vaapi`        |
| `PUID` / `PGID` / `UMASK`            | `1000` / `1000` / `002`                     | User yang menjalankan aplikasi                                           |
| `TZ`                                 | `Asia/Jakarta`                              | Zona waktu                                                               |
| `PORT`                               | `3000`                                      | Port server                                                              |
| `BIND_ADDRESS`                       | `0.0.0.0`                                   | Alamat yang didengarkan; `compose.yaml` memakai `127.0.0.1`              |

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

## AI vision (slide, diagram)

Converter **smart** menjalankan mesin `pdf2md-smart` dari `~/tools/pdf2md` (salinannya ada di
`engines/pdf2md-smart.py`; perbarui dengan menyalin ulang file itu). Untuk tiap halaman PDF:

- halaman yang isinya terutama teks dibaca MarkItDown;
- halaman visual (gambar, diagram, screenshot, slide tanpa teks) dikirim sebagai gambar ke model vision,
  yang menuliskannya sebagai Markdown (`> **Figure:** …` untuk diagram).

Lalu header/footer yang berulang dibuang dan hasilnya dicek terhadap teks asli PDF. Job diberi catatan
seperti "4 dari 12 halaman lewat vision; cek ulang hlm 7".

Modelnya diatur di `compose.yaml`:

- **Ollama** (default, `SMART_MODEL=qwen3.5:9b`): Ollama harus berjalan di Windows atau WSL dengan model
  itu sudah di-`ollama pull`. Kalau belum, job gagal dengan pesan yang menjelaskannya. Data tidak keluar
  dari PC ini.
- **Amazon Bedrock** (`SMART_MODEL=bedrock:apac.amazon.nova-pro-v1:0`): API key dibaca dari
  `~/.config/pdf2md/bedrock-api-key` (di-mount read-only). **Gambar halaman dan teksnya dikirim ke AWS**
  dan ada biayanya.

Setelah mengubah `compose.yaml`, jalankan `docker compose up -d` (tanpa build).

## PDF ke PowerPoint (font ikut di-embed)

Converter **pdfslides** (pdf → pptx/odp) membuka PDF dengan LibreOffice Impress, satu slide per
halaman. Teks menjadi text box yang bisa diedit, dan hasil scan menjadi gambar. **Font teks di-embed ke
file**, jadi PowerPoint tidak menggantinya dengan font lain, di PC mana pun.

Syaratnya, font itu harus terpasang di Windows. `compose.yaml` me-mount `C:\Windows\Fonts` dan folder font
user (read-only) ke container. Font dari PDF tidak bisa dipakai, karena PDF hanya membawa potongan font
(huruf yang terpakai saja). Catatan job menyebutkan font yang di-embed dan font yang belum terpasang:

1. Pasang font yang disebut (unduh, klik kanan, **Install**).
2. Jalankan `docker compose restart` supaya font baru terbaca.
3. Konversi ulang.

Font yang dimiliki semua PC (Arial, Calibri, …) tidak di-embed. Font yang lisensinya melarang embedding
tetap akan diganti di PC lain.

## API

UI memakai API ini; bisa juga dipanggil langsung.

| Endpoint                         | Keterangan                                                   |
| -------------------------------- | ------------------------------------------------------------ |
| `GET  /api/config`               | Label folder hasil                                           |
| `GET  /api/targets?file=x.png`   | Format tujuan per converter (`?ext=png` juga bisa)           |
| `POST /api/convert`              | multipart: `files` (1+), `target`, `converter` → `{ jobId }` |
| `POST /api/uploads`              | multipart `files`: simpan file untuk workspace → `Upload[]`  |
| `GET  /api/uploads?category=x`   | File workspace (per kategori)                                |
| `DELETE /api/uploads/:id`        | Hapus file workspace (hasil konversi tetap ada)              |
| `GET  /api/uploads/:id/file`     | File aslinya (untuk pratinjau)                               |
| `GET  /api/uploads/:id/preview`  | Pratinjau buatan server (PDF/PNG) → `{ kind, url }`          |
| `POST /api/uploads/convert`      | JSON `{ uploads: [id], target, converter }` → `{ jobId }`    |
| `GET  /api/jobs/:id/files/:name` | File hasil konversi (`/preview` untuk pratinjau server)      |
| `POST /api/download`             | JSON `{ url, format: "mp3"\|"mp4", quality? }` → `{ jobId }` |
| `GET  /api/jobs`                 | Job selama server menyala (terbaru dulu)                     |
| `GET  /api/jobs/:id/events`      | Progres live (server-sent events)                            |
| `POST /api/jobs/:id/cancel`      | Batalkan download yang sedang berjalan                       |
| `GET  /api/ytdlp/version`        | Versi yt-dlp                                                 |
| `POST /api/ytdlp/update`         | JSON `{ channel?: "stable"\|"nightly" }`                     |
| `GET  /healthcheck`              | `{ status: "ok" }`                                           |

Contoh:

```bash
curl -F files=@foto.heic -F target=jpeg -F converter=vips localhost:3000/api/convert
curl -H 'content-type: application/json' \
  -d '{"url":"https://…","format":"mp4","quality":"1080"}' localhost:3000/api/download
```

## Converter

| Converter                                                       | Use case                     | Converts from | Converts to |
| --------------------------------------------------------------- | ---------------------------- | ------------- | ----------- |
| [Inkscape](https://inkscape.org/)                               | Vector images                | 7             | 17          |
| [libjxl](https://github.com/libjxl/libjxl)                      | JPEG XL                      | 11            | 11          |
| [resvg](https://github.com/RazrFalcon/resvg)                    | SVG                          | 1             | 1           |
| [Vips](https://github.com/libvips/libvips)                      | Images                       | 45            | 23          |
| [libheif](https://github.com/strukturag/libheif)                | HEIF                         | 2             | 4           |
| [XeLaTeX](https://tug.org/xetex/)                               | LaTeX                        | 1             | 1           |
| [Calibre](https://calibre-ebook.com/)                           | E-books                      | 26            | 19          |
| [LibreOffice](https://www.libreoffice.org/)                     | Documents                    | 41            | 22          |
| [Oxi](https://github.com/Ryujiyasu/oxi)                         | Word documents               | 3             | 2           |
| [Dasel](https://github.com/TomWright/dasel)                     | Data Files                   | 5             | 4           |
| [DjVuLibre](https://djvu.sourceforge.net/)                      | Documents                    | 2             | 2           |
| [Pandoc](https://pandoc.org/)                                   | Documents                    | 43            | 65          |
| [msgconvert](https://github.com/mvz/email-outlook-message-perl) | Outlook                      | 1             | 1           |
| VCF to CSV                                                      | Contacts                     | 1             | 1           |
| [dvisvgm](https://dvisvgm.de/)                                  | Vector images                | 4             | 2           |
| [ImageMagick](https://imagemagick.org/)                         | Images                       | 245           | 183         |
| [GraphicsMagick](http://www.graphicsmagick.org/)                | Images                       | 167           | 130         |
| [Assimp](https://github.com/assimp/assimp)                      | 3D Assets                    | 77            | 23          |
| [FFmpeg](https://ffmpeg.org/)                                   | Video                        | ~472          | ~199        |
| [Potrace](https://potrace.sourceforge.net/)                     | Raster to vector             | 4             | 11          |
| [VTracer](https://github.com/visioncortex/vtracer)              | Raster to vector             | 8             | 1           |
| [Markitdown](https://github.com/microsoft/markitdown)           | Documents                    | 6             | 1           |
| [pdftoppm](https://poppler.freedesktop.org/) (pdfpages)         | PDF ke gambar, semua halaman | 1             | 3           |
| LibreOffice Impress (pdfslides), font di-embed                  | PDF ke presentasi            | 1             | 2           |
| [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF) + Tesseract    | PDF bergambar (OCR)          | 1             | 2           |
| pdf2md-smart (PyMuPDF + Ollama/Bedrock)                         | PDF slide/diagram            | 1             | 1           |
| [pdftops](https://poppler.freedesktop.org/)                     | Documents                    | 1             | 2           |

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
  `compose.yaml`. Kalau yang gagal unduhan dari GitHub (oxidocs, yt-dlp, `curl: (56)`), jalankan
  ulang: Docker melanjutkan dari langkah terakhir yang berhasil.
- **Converter smart: "Ollama tidak bisa dihubungi"**: jalankan Ollama. Container hanya bisa
  mencapainya lewat jaringan host (`network_mode: host` di `compose.yaml`), bukan lewat port yang
  di-publish.

## Lisensi dan kredit

Berbasis [ConvertX](https://github.com/C4illin/ConvertX) oleh C4illin dan kontributornya, dengan lisensi
[AGPL-3.0](LICENSE). Fork ini memakai lisensi yang sama.
