![ConvertX](images/logo.png)

# ConvertX (personal)

A file converter and media downloader that runs **on your own PC**, with a local web UI for a single
user. This is a personal fork of [C4illin/ConvertX](https://github.com/C4illin/ConvertX).

## Why I made this

Searching for "convert PDF to Word" or "YouTube to MP3" today more often ends on a website that
harms you than on one that helps: fake download buttons, ads and pop-ups that lead to malware, "free
conversions" that end in a paywall or a watermark, file size limits, or requests to sign in or allow
notifications. The worst part is the one you cannot see: private documents (ID cards, contracts,
transcripts, payslips) uploaded to a server whose owner is unknown and which may never delete them.

Yet almost all of those websites only wrap the same open source tools: LibreOffice, FFmpeg, Pandoc,
ImageMagick, yt-dlp. This project runs those tools directly on your PC, inside Docker, behind one
clean UI. Files never leave your computer, with no ads, no account, and no size limit.

## Preview

Home page: pick a category, or drop files straight onto the upload box.

![Home page](images/home.png)

Documents workspace: files on the left, a preview of the original file in the middle (Markdown is
rendered, math included), target formats and the preview of the result on the right.

![Documents workspace](images/document.png)

## Main Features

- **File conversion by category**: Documents, Images, Audio, Video, Data and Other, using every
  converter that ships with ConvertX (well over a thousand format combinations). Common formats come
  first and the rest are searchable; the best engine is picked automatically (e.g. LibreOffice for
  Office files, FFmpeg for video) and can still be changed.
- **Overleaf-like 3-pane workspace**: Source, Result or Both, with a draggable divider. Uploaded
  files are kept for a while (until removed, 24 hours, or a restart), so one file can be converted to
  several formats; several files can be converted at once.
- **Previews for almost every format**: PDF, images, audio, video and text open in the browser
  itself; Word, PowerPoint, e-books, HEIC, RAW and more are previewed through a PDF/PNG made by the
  server.
- **Markdown and LaTeX**: Markdown is rendered the way GitHub does it (math, tables, code, task
  lists, raw HTML); LaTeX is compiled with XeLaTeX and its errors are shown line by line. The
  **Preview | Code** switch shows the source instead.
- **"Same as preview" conversions**: Markdown to PDF/HTML/LaTeX and LaTeX to PDF use the same
  rendering as the preview, so the result looks like what you see on screen (not a plain LaTeX
  template).
- **OCR for image-only PDFs** (scans, screenshots, broken fonts) to Markdown or to a PDF whose text
  can be searched and copied. Indonesian, English and Japanese.
- **AI vision for slides and diagrams**: visual pages are read by a vision model (Ollama on this PC)
  into Markdown.
- **PDF to PowerPoint with embedded fonts**, so the slides look the same on any PC.
- **Audio/video downloads from a URL** (yt-dlp) as MP3 or MP4 with a choice of resolution, live
  progress, cancel, and a yt-dlp update button (stable/nightly).
- **Safe for synced folders**: results never overwrite another file (`name (1).ext`), failed
  conversions leave nothing behind, and the server only listens on `127.0.0.1`.

<details>
<summary><b>Details: OCR, AI vision, PDF to PowerPoint, yt-dlp</b></summary>

### OCR (image-only PDFs)

The **ocr** converter shows up in the format list for PDFs:

- **md**: the PDF's text as Markdown.
- **pdf**: the same PDF with a text layer that can be searched and copied.

`ocrmypdf --skip-text` OCRs only the pages without text, then MarkItDown reads the result. When the
PDF's own text turns out to be broken (`(cid:N)`, fonts without an encoding), every page is OCRed
again (`--force-ocr`) and the job gets the note "full-page OCR". OCR takes time: seconds to minutes
per page.

### AI vision (slides, diagrams)

The **smart** converter (`engines/pdf2md-smart.py`): pages that are mostly text are read by
MarkItDown; visual pages are sent as images to a vision model that writes them as Markdown
(`> **Figure:** …` for diagrams). Repeated headers/footers are removed and the result is checked
against the PDF's own text.

The model runs in **Ollama** on this PC (default `SMART_MODEL=qwen3.5:9b`): Ollama must be running
with that model pulled (`ollama pull`). Data stays on this PC.

### PDF to PowerPoint

The **pdfslides** converter (pdf → pptx/odp) opens the PDF with LibreOffice Impress, one slide per
page; text becomes editable text boxes. Fonts are embedded when they are installed in Windows
(`compose.yaml` mounts the Windows font folders). The job note names fonts that are missing: install
them, run `docker compose restart`, then convert again.

### Word documents saved as a web page

Some `.doc` files (forms from campus or office web systems, for example) are really HTML saved by
Word. LibreOffice reads them as a web page: it ignores their paper size and margins and spaces the
lines differently, so a one-page letter turns into two pages. These files are recognised by their
content, and their PDF (and the workspace preview) is printed by Chromium with the paper size and
margins from the file, the way Word shows it. Other targets (docx, odt, …) still use LibreOffice;
for the best docx, open the file in Word and save it as `.docx`.

### yt-dlp

Installed as a standalone binary, plus Deno (needed for YouTube). The **Update** button runs
`yt-dlp --update-to stable|nightly`; the update lasts until the container is recreated. Only the
video in the link is downloaded, not a whole playlist. Only download content you are allowed to.

</details>

## Technologies (Tech Stack)

| Part              | Technology                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| Runtime           | [Bun](https://bun.sh/) + TypeScript                                                                  |
| Server            | [Elysia](https://elysiajs.com/), server-side JSX with [@kitajs/html](https://github.com/kitajs/html) |
| UI                | [Tailwind CSS v4](https://tailwindcss.com/), TypeScript client scripts (bundled with `bun build`)    |
| Live progress     | Server-sent events, jobs kept in memory (no database)                                                |
| Preview rendering | Pandoc, XeLaTeX/latexmk, Chromium (Qt WebEngine) for HTML → PDF                                      |
| Python engines    | PyMuPDF, MarkItDown, OCRmyPDF + Tesseract, LibreOffice UNO                                           |
| Container         | Docker (Debian testing), `network_mode: host`, bound to `127.0.0.1`                                  |
| Quality           | `bun test`, tsc, ESLint, Prettier, knip, xss-scan                                                    |

<details>
<summary><b>Installed converters</b></summary>

| Converter                                                       | Use case                    | Converts from | Converts to |
| --------------------------------------------------------------- | --------------------------- | ------------- | ----------- |
| [Inkscape](https://inkscape.org/)                               | Vector images               | 7             | 17          |
| [libjxl](https://github.com/libjxl/libjxl)                      | JPEG XL                     | 11            | 11          |
| [resvg](https://github.com/RazrFalcon/resvg)                    | SVG                         | 1             | 1           |
| [Vips](https://github.com/libvips/libvips)                      | Images                      | 45            | 23          |
| [libheif](https://github.com/strukturag/libheif)                | HEIF                        | 2             | 4           |
| [XeLaTeX](https://tug.org/xetex/)                               | LaTeX                       | 1             | 1           |
| [Calibre](https://calibre-ebook.com/)                           | E-books                     | 26            | 19          |
| [LibreOffice](https://www.libreoffice.org/)                     | Documents                   | 41            | 22          |
| [Oxi](https://github.com/Ryujiyasu/oxi)                         | Word documents              | 3             | 2           |
| [Dasel](https://github.com/TomWright/dasel)                     | Data Files                  | 5             | 4           |
| [DjVuLibre](https://djvu.sourceforge.net/)                      | Documents                   | 2             | 2           |
| [Pandoc](https://pandoc.org/)                                   | Documents                   | 43            | 65          |
| [msgconvert](https://github.com/mvz/email-outlook-message-perl) | Outlook                     | 1             | 1           |
| VCF to CSV                                                      | Contacts                    | 1             | 1           |
| [dvisvgm](https://dvisvgm.de/)                                  | Vector images               | 4             | 2           |
| [ImageMagick](https://imagemagick.org/)                         | Images                      | 245           | 183         |
| [GraphicsMagick](http://www.graphicsmagick.org/)                | Images                      | 167           | 130         |
| [Assimp](https://github.com/assimp/assimp)                      | 3D Assets                   | 77            | 23          |
| [FFmpeg](https://ffmpeg.org/)                                   | Video                       | ~472          | ~199        |
| [Potrace](https://potrace.sourceforge.net/)                     | Raster to vector            | 4             | 11          |
| [VTracer](https://github.com/visioncortex/vtracer)              | Raster to vector            | 8             | 1           |
| [Markitdown](https://github.com/microsoft/markitdown)           | Documents                   | 6             | 1           |
| [pdftoppm](https://poppler.freedesktop.org/) (pdfpages)         | PDF to images, all pages    | 1             | 3           |
| LibreOffice Impress (pdfslides), fonts embedded                 | PDF to presentation         | 1             | 2           |
| [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF) + Tesseract    | Image-only PDFs (OCR)       | 1             | 2           |
| pdf2md-smart (PyMuPDF + Ollama)                                 | Slide/diagram PDFs          | 1             | 1           |
| Same as preview (Pandoc + Chromium/XeLaTeX)                     | Good-looking Markdown/LaTeX | 2             | 3           |
| [pdftops](https://poppler.freedesktop.org/)                     | Documents                   | 1             | 2           |

</details>

## Project Structure

```text
ConvertX/
├── compose.yaml            # container, output folders, Windows fonts, Ollama
├── Dockerfile              # installs every converter tool
├── engines/                # helper scripts: html2pdf.py, md2tex/, pdf2md-smart.py, pdf2slides.py
├── images/                 # logo and README screenshots
├── public/                 # static files + client scripts
│   ├── app.ts              #   picks the script of the page
│   ├── home.ts             #   category page
│   ├── workspace.ts        #   3-pane workspace
│   ├── download.ts         #   download from URL
│   ├── preview.ts          #   previews in the browser
│   └── lib.ts, dom.ts      #   shared helpers
├── src/
│   ├── index.tsx           # Elysia server
│   ├── api/                # endpoints: convert, download, jobs, files (uploads, results, previews), config
│   ├── converters/         # one file per CLI tool + the registry (main.ts)
│   ├── downloaders/        # yt-dlp
│   ├── pages/, components/ # pages (JSX): categories, workspace, download
│   ├── categories.ts       # categories, common formats, preferred engines
│   ├── preview.ts          # previews made by the server (PDF/PNG/HTML)
│   ├── render.ts           # Markdown/LaTeX rendering (used by previews and conversions)
│   ├── uploads.ts, jobs.ts # workspace files and in-memory jobs
│   └── helpers/            # env, unique file names, serving files safely
└── tests/                  # unit tests (bun test) and integration tests (Docker)
```

## How to Use in Localhost

### 1. Run it

Requires Docker. On Windows + WSL2 (Docker Engine inside WSL):

```bash
git clone -b personalized https://github.com/IlkhamAbdillah/ConvertX.git
cd ConvertX
docker compose up -d --build
```

Then open <http://localhost:3000>. The first build takes a while (about 850 MB of Debian packages:
LibreOffice, Calibre, TeX Live, …); later builds use the cache. After changing only `compose.yaml`,
`docker compose up -d` is enough.

The container uses the host network so it can reach Ollama on Windows' `localhost`, and the server
only listens on `127.0.0.1` (`BIND_ADDRESS`) because there is no login: **do not expose it to a
network**.

### 2. Use it

1. Pick a category on the home page, or drop files onto the upload box (the category is chosen for
   you).
2. Click a file in the left pane to preview it.
3. Choose a target format (and an engine if needed), tick **All files** to convert them all, then
   **Convert**. The result is previewed on the right and saved in the output folder.
4. For audio/video from the internet, open **Download**, paste the URL, and choose MP3 or MP4.

### 3. Output folders

Set in `compose.yaml` (adjust them to your PC):

| Purpose          | On the host (WSL)                                      | In the container |
| ---------------- | ------------------------------------------------------ | ---------------- |
| Converted files  | `/mnt/c/Users/ilham/OneDrive/Documents/Tools/ConvertX` | `/out/convert`   |
| Downloaded media | `/mnt/c/Users/ilham/Downloads`                         | `/out/downloads` |

The container never chowns these folders.

<details>
<summary><b>Environment variables</b></summary>

| Name                                 | Default                                     | Description                                                         |
| ------------------------------------ | ------------------------------------------- | ------------------------------------------------------------------- |
| `CONVERT_OUTPUT_DIR`                 | `/out/convert` (Docker)                     | Folder for converted files                                          |
| `DOWNLOAD_OUTPUT_DIR`                | `/out/downloads` (Docker)                   | Folder for downloads                                                |
| `CONVERT_OUTPUT_LABEL`               | = `CONVERT_OUTPUT_DIR`                      | Path shown in the UI (e.g. the Windows path)                        |
| `DOWNLOAD_OUTPUT_LABEL`              | = `DOWNLOAD_OUTPUT_DIR`                     | Path shown in the UI                                                |
| `WORK_DIR`                           | `/tmp/convertx-work`                        | Temporary work folder (uploads, processing); cleaned after each job |
| `MAX_CONVERT_PROCESS`                | `0` (no limit)                              | Conversions running at the same time within one job                 |
| `OCR_LANGUAGES`                      | `ind+eng+jpn`                               | OCR languages (Tesseract), joined with `+`                          |
| `PDF_PAGE_DPI`                       | `150`                                       | Image resolution for PDF to PNG/JPG/TIFF (pdfpages converter)       |
| `SMART_MODEL`                        | `qwen3.5:9b`                                | Ollama vision model                                                 |
| `OLLAMA_URL`                         | `http://127.0.0.1:11434`                    | Ollama address                                                      |
| `SMART_PYTHON` / `SMART_ENGINE`      | MarkItDown venv / `engines/pdf2md-smart.py` | Python and script of the smart engine                               |
| `HTML2PDF_ENGINE` / `MD2TEX_DIR`     | `engines/html2pdf.py` / `engines/md2tex`    | HTML → PDF printer and md → tex files (the Same as preview engine)  |
| `YTDLP_PATH`                         | `/opt/yt-dlp/yt-dlp`                        | Location of yt-dlp                                                  |
| `FFMPEG_ARGS` / `FFMPEG_OUTPUT_ARGS` |                                             | Extra ffmpeg input/output arguments, e.g. `-hwaccel vaapi`          |
| `PUID` / `PGID` / `UMASK`            | `1000` / `1000` / `002`                     | User that runs the app                                              |
| `TZ`                                 | `Asia/Jakarta`                              | Time zone                                                           |
| `PORT`                               | `3000`                                      | Server port                                                         |
| `BIND_ADDRESS`                       | `0.0.0.0`                                   | Address to listen on; `compose.yaml` uses `127.0.0.1`               |

The `DEBIAN_MIRROR` build argument (in `compose.yaml`, under `build.args`) picks the Debian mirror
for the build. The default is `deb.debian.org`; this setup uses `kartolo.sby.datautama.net.id`
because it is much faster from the local network.

</details>

<details>
<summary><b>API</b></summary>

The UI uses this API; it can also be called directly.

| Endpoint                         | Description                                                  |
| -------------------------------- | ------------------------------------------------------------ |
| `GET  /api/config`               | Output folder labels                                         |
| `GET  /api/targets?file=x.png`   | Target formats per converter (`?ext=png` works too)          |
| `POST /api/convert`              | multipart: `files` (1+), `target`, `converter` → `{ jobId }` |
| `POST /api/uploads`              | multipart `files`: keep files for the workspace → `Upload[]` |
| `GET  /api/uploads?category=x`   | Workspace files (per category)                               |
| `DELETE /api/uploads/:id`        | Remove a workspace file (converted files are kept)           |
| `GET  /api/uploads/:id/file`     | The original file (for previews)                             |
| `GET  /api/uploads/:id/preview`  | Preview made by the server (PDF/PNG/HTML) → `{ kind, url }`  |
| `POST /api/uploads/convert`      | JSON `{ uploads: [id], target, converter }` → `{ jobId }`    |
| `GET  /api/jobs/:id/files/:name` | A converted file (`/preview` for the server preview)         |
| `POST /api/download`             | JSON `{ url, format: "mp3"\|"mp4", quality? }` → `{ jobId }` |
| `GET  /api/jobs`                 | Jobs since the server started (newest first)                 |
| `GET  /api/jobs/:id/events`      | Live progress (server-sent events)                           |
| `POST /api/jobs/:id/cancel`      | Cancel a running download                                    |
| `GET  /api/ytdlp/version`        | yt-dlp version                                               |
| `POST /api/ytdlp/update`         | JSON `{ channel?: "stable"\|"nightly" }`                     |
| `GET  /healthcheck`              | `{ status: "ok" }`                                           |

Examples:

```bash
curl -F files=@photo.heic -F target=jpeg -F converter=vips localhost:3000/api/convert
curl -H 'content-type: application/json' \
  -d '{"url":"https://…","format":"mp4","quality":"1080"}' localhost:3000/api/download
```

</details>

### Development (without Docker)

```bash
bun install
bun run dev    # server + client with watch, http://localhost:3000
bun test       # unit tests (converter tools and yt-dlp need not be installed)
bun run lint   # tsc, knip, eslint, prettier, xss-scan
```

Without Docker, results go to `./data/convert` and `./data/downloads`, and only the tools installed
on the system can be used. Integration tests (converting real files, inside Docker):

```bash
docker build --target test --build-arg DEBIAN_MIRROR=http://kartolo.sby.datautama.net.id/debian -t convertx:test .
bun run test:integration:run
```

### Troubleshooting

- **`docker-credential-desktop.exe: exec format error`** while building: WSL cannot run Windows
  programs (interop is gone) while `~/.docker/config.json` has `"credsStore": "desktop.exe"`. Fix
  interop:

  ```bash
  sudo sh -c 'echo :WSLInterop:M::MZ::/init:PF > /proc/sys/fs/binfmt_misc/register'
  echo ':WSLInterop:M::MZ::/init:PF' | sudo tee /usr/lib/binfmt.d/WSLInterop.conf
  ```

- **Build fails with `Connection timed out`** while downloading Debian packages: change
  `DEBIAN_MIRROR` in `compose.yaml`. If a download from GitHub fails (oxidocs, yt-dlp,
  `curl: (56)`), run the build again: Docker continues from the last step that succeeded.
- **smart converter: "Cannot reach Ollama"**: start Ollama. The container can only reach it through
  the host network (`network_mode: host` in `compose.yaml`), not through a published port.

## References

- [C4illin/ConvertX](https://github.com/C4illin/ConvertX): the original project (UI, converter
  registry and most converters).
- [IlkhamAbdillah/pdf2md](https://github.com/IlkhamAbdillah/pdf2md): origin of the OCR and AI vision
  engines (`engines/pdf2md-smart.py`).
- Converter tools: [LibreOffice](https://www.libreoffice.org/), [Pandoc](https://pandoc.org/),
  [Calibre](https://calibre-ebook.com/), [FFmpeg](https://ffmpeg.org/),
  [ImageMagick](https://imagemagick.org/), [libvips](https://www.libvips.org/),
  [TeX Live / XeLaTeX](https://tug.org/texlive/), [Inkscape](https://inkscape.org/), and the others
  in the converter table.
- Downloads: [yt-dlp](https://github.com/yt-dlp/yt-dlp), [Deno](https://deno.com/).
- OCR and AI: [OCRmyPDF](https://github.com/ocrmypdf/OCRmyPDF),
  [Tesseract](https://github.com/tesseract-ocr/tesseract),
  [MarkItDown](https://github.com/microsoft/markitdown), [PyMuPDF](https://pymupdf.readthedocs.io/),
  [Ollama](https://ollama.com/).
- Rendering: [Qt WebEngine](https://doc.qt.io/qt-6/qtwebengine-index.html) (HTML → PDF),
  [latexmk](https://ctan.org/pkg/latexmk), [tcolorbox](https://ctan.org/pkg/tcolorbox).
- Web: [Bun](https://bun.sh/), [Elysia](https://elysiajs.com/),
  [Tailwind CSS](https://tailwindcss.com/), [@kitajs/html](https://github.com/kitajs/html).

License: [AGPL-3.0](LICENSE), the same as ConvertX. Built on the work of C4illin and contributors.
