![ConvertX](images/logo.png)

# ConvertX (personal)

Konverter file dan pengunduh media yang berjalan **di PC sendiri**, dengan web UI lokal untuk satu
pengguna. Ini fork pribadi dari [C4illin/ConvertX](https://github.com/C4illin/ConvertX).

## Kenapa dibuat

Mencari "convert PDF to Word" atau "YouTube to MP3" sekarang lebih sering berakhir di website yang
merugikan daripada yang membantu: tombol download palsu, iklan dan pop-up yang mengarah ke malware,
"konversi gratis" yang ujungnya minta bayar atau memberi watermark, batas ukuran file, sampai
permintaan login atau izin notifikasi. Yang paling berbahaya tidak terlihat: dokumen pribadi
(KTP, kontrak, transkrip, slip gaji) diunggah ke server yang tidak jelas pemiliknya dan tidak jelas
kapan dihapus.

Padahal hampir semua website itu hanya membungkus tool open source yang sama: LibreOffice, FFmpeg,
Pandoc, ImageMagick, yt-dlp. Project ini menjalankan tool-tool itu langsung di PC sendiri, di dalam
Docker, dengan satu UI yang rapi. File tidak pernah keluar dari komputer (kecuali kamu memilih AI
vision lewat Amazon Bedrock), tanpa iklan, tanpa akun, tanpa batas ukuran.

## Preview

Halaman utama: pilih kategori, atau langsung tarik file ke kotak unggah.

![Halaman utama](images/home.png)

Workspace Dokumen: daftar file di kiri, pratinjau file asli di tengah (Markdown dirender lengkap
dengan rumus), format tujuan dan pratinjau hasil di kanan.

![Workspace Dokumen](images/dokumen.png)

## Main Features

- **Konversi file per kategori**: Dokumen, Gambar, Audio, Video, Data, dan Lainnya, memakai semua
  converter bawaan ConvertX (lebih dari seribu kombinasi format). Format yang sering dipakai tampil
  di depan, sisanya bisa dicari; engine yang paling cocok dipilih otomatis (mis. LibreOffice untuk
  Office, FFmpeg untuk video) dan tetap bisa diganti.
- **Workspace 3 panel seperti Overleaf**: tampilan Sumber, Hasil, atau Keduanya dengan pembatas yang
  bisa digeser. File yang diunggah disimpan sementara (sampai dihapus, 24 jam, atau restart) supaya
  bisa dikonversi berkali-kali ke format lain; konversi banyak file sekaligus juga bisa.
- **Pratinjau hampir semua format**: PDF, gambar, audio, video, dan teks dibuka langsung oleh browser;
  Word, PowerPoint, e-book, HEIC, RAW, dan lainnya dipratinjau lewat PDF/PNG buatan server.
- **Markdown dan LaTeX**: Markdown dirender seperti GitHub (rumus, tabel, kode, checklist, HTML
  mentah), LaTeX dikompilasi dengan XeLaTeX dan errornya ditampilkan per baris. Tombol
  **Tampilan | Kode** menukar dengan sumbernya.
- **Konversi "Seperti pratinjau"**: Markdown ke PDF/HTML/LaTeX dan LaTeX ke PDF memakai render yang
  sama dengan pratinjau, jadi hasilnya sama dengan yang terlihat di layar (bukan template LaTeX polos).
- **OCR untuk PDF bergambar** (scan, screenshot, font rusak) ke Markdown atau ke PDF yang teksnya bisa
  dicari dan disalin. Bahasa Indonesia, Inggris, dan Jepang.
- **AI vision untuk slide dan diagram**: halaman visual dibaca model vision (Ollama di PC ini, atau
  Amazon Bedrock) menjadi Markdown.
- **PDF ke PowerPoint dengan font ikut di-embed**, jadi tampilannya tidak berubah di PC lain.
- **Download audio/video dari URL** (yt-dlp) sebagai MP3 atau MP4 dengan pilihan resolusi, progres
  live, bisa dibatalkan, dan tombol update yt-dlp (stable/nightly).
- **Aman untuk folder sinkron**: hasil tidak pernah menimpa file lain (`nama (1).ext`), konversi yang
  gagal tidak meninggalkan file, dan server hanya bisa dibuka dari `127.0.0.1`.

<details>
<summary><b>Detail: OCR, AI vision, PDF ke PowerPoint, yt-dlp</b></summary>

### OCR (PDF bergambar)

Converter **ocr** muncul di daftar format saat memilih PDF:

- **md**: teks PDF sebagai Markdown.
- **pdf**: PDF yang sama, ditambah lapisan teks yang bisa dicari dan disalin.

`ocrmypdf --skip-text` meng-OCR hanya halaman yang belum punya teks, lalu MarkItDown membacanya. Kalau
teks bawaan PDF ternyata rusak (`(cid:N)`, font tanpa encoding), semua halaman di-OCR ulang
(`--force-ocr`) dan job diberi catatan "full-page OCR". OCR butuh waktu: detik sampai menit per
halaman.

### AI vision (slide, diagram)

Converter **smart** (`engines/pdf2md-smart.py`): halaman yang isinya terutama teks dibaca MarkItDown,
halaman visual dikirim sebagai gambar ke model vision yang menuliskannya sebagai Markdown
(`> **Figure:** …` untuk diagram). Header/footer berulang dibuang dan hasilnya dicek terhadap teks asli.

- **Ollama** (default, `SMART_MODEL=qwen3.5:9b`): Ollama harus berjalan dengan model itu sudah
  di-`ollama pull`. Data tidak keluar dari PC ini.
- **Amazon Bedrock** (`SMART_MODEL=bedrock:apac.amazon.nova-pro-v1:0`): API key dibaca dari
  `~/.config/pdf2md/bedrock-api-key`. **Gambar halaman dan teksnya dikirim ke AWS** dan ada biayanya.

### PDF ke PowerPoint

Converter **pdfslides** (pdf → pptx/odp) membuka PDF dengan LibreOffice Impress, satu slide per
halaman; teks menjadi text box yang bisa diedit. Font di-embed kalau terpasang di Windows
(`compose.yaml` me-mount folder font Windows). Catatan job menyebut font yang belum terpasang: pasang
font itu, `docker compose restart`, lalu konversi ulang.

### yt-dlp

Dipasang sebagai binary standalone ditambah Deno (dibutuhkan YouTube). Tombol **Update** menjalankan
`yt-dlp --update-to stable|nightly`; hasilnya berlaku sampai container dibuat ulang. Hanya video di
link yang diunduh, bukan seluruh playlist. Unduh hanya konten yang memang boleh diunduh.

</details>

## Technologies (Tech Stack)

| Bagian           | Teknologi                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| Runtime          | [Bun](https://bun.sh/) + TypeScript                                                                  |
| Server           | [Elysia](https://elysiajs.com/), JSX di server dengan [@kitajs/html](https://github.com/kitajs/html) |
| UI               | [Tailwind CSS v4](https://tailwindcss.com/), script client TypeScript (di-bundle `bun build`)        |
| Progres live     | Server-sent events, job disimpan di memori (tanpa database)                                          |
| Render pratinjau | Pandoc, XeLaTeX/latexmk, Chromium (Qt WebEngine) untuk HTML → PDF                                    |
| Engine Python    | PyMuPDF, MarkItDown, OCRmyPDF + Tesseract, LibreOffice UNO                                           |
| Container        | Docker (Debian testing), `network_mode: host`, terikat ke `127.0.0.1`                                |
| Kualitas         | `bun test`, tsc, ESLint, Prettier, knip, xss-scan                                                    |

<details>
<summary><b>Converter yang terpasang</b></summary>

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
| Seperti pratinjau (pandoc + Chromium/XeLaTeX)                   | Markdown/LaTeX rapi          | 2             | 3           |
| [pdftops](https://poppler.freedesktop.org/)                     | Documents                    | 1             | 2           |

</details>

## Project Structure

```text
ConvertX/
├── compose.yaml            # container, folder hasil, font Windows, Ollama/Bedrock
├── Dockerfile              # resep instalasi semua tool converter
├── engines/                # script pembantu: html2pdf.py, md2tex/, pdf2md-smart.py, pdf2slides.py
├── images/                 # logo dan screenshot README
├── public/                 # file statis + script client
│   ├── app.ts              #   memilih script per halaman
│   ├── home.ts             #   halaman kategori
│   ├── workspace.ts        #   workspace 3 panel
│   ├── download.ts         #   download dari URL
│   ├── preview.ts          #   pratinjau di browser
│   └── lib.ts, dom.ts      #   fungsi bersama
├── src/
│   ├── index.tsx           # server Elysia
│   ├── api/                # endpoint: convert, download, jobs, files (upload, hasil, pratinjau), config
│   ├── converters/         # satu file per tool CLI + registry (main.ts)
│   ├── downloaders/        # yt-dlp
│   ├── pages/, components/ # halaman (JSX): kategori, workspace, download
│   ├── categories.ts       # kategori, format populer, engine pilihan
│   ├── preview.ts          # pratinjau buatan server (PDF/PNG/HTML)
│   ├── render.ts           # render Markdown/LaTeX (dipakai pratinjau dan konversi)
│   ├── uploads.ts, jobs.ts # file workspace dan job di memori
│   └── helpers/            # env, nama file unik, menyajikan file dengan aman
└── tests/                  # unit test (bun test) dan integration test (Docker)
```

## How to Use in Localhost

### 1. Jalankan

Butuh Docker. Di Windows + WSL2 (Docker Engine di dalam WSL):

```bash
git clone -b personalized https://github.com/IlkhamAbdillah/ConvertX.git
cd ConvertX
docker compose up -d --build
```

Lalu buka <http://localhost:3000>. Build pertama lama (± 850 MB paket Debian: LibreOffice, Calibre,
TeX Live, …); build berikutnya memakai cache. Setelah mengubah `compose.yaml` saja, cukup
`docker compose up -d`.

Container memakai jaringan host supaya bisa memanggil Ollama di `localhost` Windows, dan server hanya
mendengarkan `127.0.0.1` (`BIND_ADDRESS`) karena tidak ada login: **jangan dibuka ke jaringan**.

### 2. Pakai

1. Pilih kategori di halaman utama, atau tarik file ke kotak unggah (kategori dipilih otomatis).
2. Klik file di panel kiri untuk melihat pratinjaunya.
3. Pilih format tujuan (dan engine kalau perlu), centang **Semua file** untuk konversi massal, lalu
   **Konversi**. Hasil langsung dipratinjau di kanan dan tersimpan di folder hasil.
4. Untuk audio/video dari internet, buka **Download**, tempel URL, pilih MP3 atau MP4.

### 3. Folder hasil

Diatur di `compose.yaml` (sesuaikan dengan PC kamu):

| Fungsi         | Di host (WSL)                                          | Di container     |
| -------------- | ------------------------------------------------------ | ---------------- |
| Hasil konversi | `/mnt/c/Users/ilham/OneDrive/Documents/Tools/ConvertX` | `/out/convert`   |
| Hasil download | `/mnt/c/Users/ilham/Downloads`                         | `/out/downloads` |

Folder ini tidak pernah di-chown oleh container.

<details>
<summary><b>Environment variables</b></summary>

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
| `HTML2PDF_ENGINE` / `MD2TEX_DIR`     | `engines/html2pdf.py` / `engines/md2tex`    | Pencetak HTML → PDF dan berkas md → tex (engine Seperti pratinjau)       |
| `YTDLP_PATH`                         | `/opt/yt-dlp/yt-dlp`                        | Lokasi yt-dlp                                                            |
| `FFMPEG_ARGS` / `FFMPEG_OUTPUT_ARGS` |                                             | Argumen tambahan ffmpeg untuk input/output, mis. `-hwaccel vaapi`        |
| `PUID` / `PGID` / `UMASK`            | `1000` / `1000` / `002`                     | User yang menjalankan aplikasi                                           |
| `TZ`                                 | `Asia/Jakarta`                              | Zona waktu                                                               |
| `PORT`                               | `3000`                                      | Port server                                                              |
| `BIND_ADDRESS`                       | `0.0.0.0`                                   | Alamat yang didengarkan; `compose.yaml` memakai `127.0.0.1`              |

Build argument `DEBIAN_MIRROR` (di `compose.yaml`, bagian `build.args`) memilih mirror Debian untuk
build. Default `deb.debian.org`; di sini dipakai `kartolo.sby.datautama.net.id` karena jauh lebih
cepat dari jaringan lokal.

</details>

<details>
<summary><b>API</b></summary>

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

</details>

### Development (tanpa Docker)

```bash
bun install
bun run dev    # server + client dengan watch, http://localhost:3000
bun test       # unit test (tool converter dan yt-dlp tidak perlu terpasang)
bun run lint   # tsc, knip, eslint, prettier, xss-scan
```

Tanpa Docker, hasil ditulis ke `./data/convert` dan `./data/downloads`, dan hanya tool yang terpasang
di sistem yang bisa dipakai. Integration test (mengonversi file sungguhan, di dalam Docker):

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

## References

- [C4illin/ConvertX](https://github.com/C4illin/ConvertX): project asal (UI, registry converter, dan
  sebagian besar converter).
- `~/tools/pdf2md`: asal mesin OCR dan AI vision (`engines/pdf2md-smart.py`).
- Tool converter: [LibreOffice](https://www.libreoffice.org/), [Pandoc](https://pandoc.org/),
  [Calibre](https://calibre-ebook.com/), [FFmpeg](https://ffmpeg.org/),
  [ImageMagick](https://imagemagick.org/), [libvips](https://www.libvips.org/),
  [TeX Live / XeLaTeX](https://tug.org/texlive/), [Inkscape](https://inkscape.org/), dan lainnya di
  tabel converter.
- Download: [yt-dlp](https://github.com/yt-dlp/yt-dlp), [Deno](https://deno.com/).
- OCR dan AI: [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF),
  [Tesseract](https://github.com/tesseract-ocr/tesseract),
  [MarkItDown](https://github.com/microsoft/markitdown), [PyMuPDF](https://pymupdf.readthedocs.io/),
  [Ollama](https://ollama.com/), [Amazon Bedrock](https://aws.amazon.com/bedrock/).
- Render: [Qt WebEngine](https://doc.qt.io/qt-6/qtwebengine-index.html) (HTML → PDF),
  [latexmk](https://ctan.org/pkg/latexmk), [tcolorbox](https://ctan.org/pkg/tcolorbox).
- Web: [Bun](https://bun.sh/), [Elysia](https://elysiajs.com/),
  [Tailwind CSS](https://tailwindcss.com/), [@kitajs/html](https://github.com/kitajs/html).

Lisensi: [AGPL-3.0](LICENSE), sama dengan ConvertX. Berbasis karya C4illin dan para kontributornya.
