FROM oven/bun:1.5.0-slim AS base
WORKDIR /app
COPY package.json bun.lock /app/
RUN bun install --frozen-lockfile
COPY . .

RUN bun run build:bin

FROM debian:testing-slim AS release
LABEL org.opencontainers.image.source="https://github.com/C4illin/ConvertX"
WORKDIR /app

# Debian mirror for apt; the default is the official CDN. compose.yaml can point it at a mirror
# that is faster from the user's network. apt checks the package signatures, whatever the mirror.
ARG DEBIAN_MIRROR=http://deb.debian.org/debian
RUN sed -i -E "s|^URIs: http://deb.debian.org/debian$|URIs: ${DEBIAN_MIRROR}|" \
  /etc/apt/sources.list.d/debian.sources && \
  printf 'Acquire::Retries "10";\nAcquire::http::Timeout "60";\nAcquire::https::Timeout "60";\n' \
  > /etc/apt/apt.conf.d/80-retries

# install additional dependencies 
ENV PIPX_HOME=/opt/pipx
ENV PIPX_BIN_DIR=/usr/local/bin

RUN apt-get update && apt-get install -y \
  assimp-utils \
  ca-certificates \
  calibre \
  curl \
  dasel \
  dcraw \
  djvulibre-bin \
  dvisvgm \
  ffmpeg \
  ghostscript \
  gosu \
  graphicsmagick \
  imagemagick-7.q16 \
  inkscape \
  latexmk \
  libheif-examples \
  libjxl-tools \
  libreoffice-calc-nogui \
  libreoffice-draw-nogui \
  libreoffice-writer-nogui \
  libva2 \
  libvips-tools \
  libemail-address-perl \
  libemail-outlook-message-perl \
  lmodern \
  mupdf-tools \
  pandoc \
  poppler-utils \
  potrace \
  python3-numpy \
  python3-tinycss2 \
  resvg \
  texlive \
  texlive-fonts-recommended \
  texlive-latex-extra \
  texlive-latex-recommended \
  texlive-xetex \
  python3 \
  python3-pip \
  pipx \
  --no-install-recommends \
  && pipx install "markitdown[all]" \
  && rm -rf /var/lib/apt/lists/*

# Remove when patch is released
RUN pipx runpip markitdown install --upgrade --no-cache-dir "Brotli>=1.2.1" "brotlicffi>=1.2.1.0"

# OCR for image-only PDFs (the "ocr" converter, from github.com/IlkhamAbdillah/pdf2md). Its own layer, so adding it
# does not invalidate the large package layer above. Languages: Indonesian, English, Japanese.
RUN apt-get update && apt-get install -y --no-install-recommends \
  ocrmypdf \
  tesseract-ocr \
  tesseract-ocr-eng \
  tesseract-ocr-ind \
  tesseract-ocr-jpn \
  && rm -rf /var/lib/apt/lists/*

RUN groupadd -g 1000 convertx && \
  useradd -u 1000 -g convertx -d /home/convertx -m -s /bin/bash convertx

# Install VTracer binary
RUN ARCH=$(uname -m) && \
  if [ "$ARCH" = "aarch64" ]; then \
  VTRACER_ASSET="vtracer-aarch64-unknown-linux-musl.tar.gz"; \
  else \
  VTRACER_ASSET="vtracer-x86_64-unknown-linux-musl.tar.gz"; \
  fi && \
  curl -L -o /tmp/vtracer.tar.gz "https://github.com/visioncortex/vtracer/releases/download/0.6.4/${VTRACER_ASSET}" && \
  tar -xzf /tmp/vtracer.tar.gz -C /tmp/ && \
  mv /tmp/vtracer /usr/local/bin/vtracer && \
  chmod +x /usr/local/bin/vtracer && \
  rm /tmp/vtracer.tar.gz

# Install oxidocs binary (docx, pptx and xlsx to pdf/png). It writes the fonts it
# carries next to itself on first use, so that is done here, as root: with PUID
# set, /usr/local/bin is not writable when it runs.
# renovate: datasource=github-releases depName=Ryujiyasu/oxi versioning=regex:^(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)(?:-static\.(?<build>\d+))?$ extractVersion=^oxidocs-v(?<version>.+)$
ARG OXIDOCS_VERSION=0.9.0-static.6
RUN ARCH=$(uname -m) && \
  if [ "$ARCH" = "aarch64" ]; then \
  OXIDOCS_ASSET="oxidocs-aarch64-unknown-linux-musl"; \
  else \
  OXIDOCS_ASSET="oxidocs-x86_64-unknown-linux-musl"; \
  fi && \
  curl -fL -o /tmp/oxidocs.tar.gz "https://github.com/Ryujiyasu/oxi/releases/download/oxidocs-v${OXIDOCS_VERSION}/${OXIDOCS_ASSET}.tar.gz" && \
  tar -xzf /tmp/oxidocs.tar.gz -C /tmp/ && \
  mv "/tmp/${OXIDOCS_ASSET}/oxidocs" /usr/local/bin/oxidocs && \
  chmod +x /usr/local/bin/oxidocs && \
  oxidocs fonts-index > /dev/null && \
  rm -r /tmp/oxidocs.tar.gz "/tmp/${OXIDOCS_ASSET}"

# yt-dlp as the standalone (zipimport) release, not via pip: only this build can update itself,
# which the "Update" button in the UI relies on. It lives in its own folder owned by the app user
# so the update can replace it; entrypoint.sh keeps the ownership in step with PUID. An update
# lasts until the container is recreated; rebuilding the image fetches the newest release again.
RUN mkdir -p /opt/yt-dlp && \
  curl -fL -o /opt/yt-dlp/yt-dlp "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp" && \
  chmod 755 /opt/yt-dlp/yt-dlp && \
  chown -R convertx:convertx /opt/yt-dlp && \
  /opt/yt-dlp/yt-dlp --version
ENV YTDLP_PATH=/opt/yt-dlp/yt-dlp
ENV PATH="/opt/yt-dlp:${PATH}"

# Deno: the JavaScript runtime yt-dlp needs for YouTube
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno

# The "smart" converter: pdf2md-smart (from github.com/IlkhamAbdillah/pdf2md) runs in the MarkItDown venv and needs
# PyMuPDF (page analysis, rendering) and the OpenAI client (Ollama's API). After the downloads above,
# so changing it does not repeat them.
# LibreOffice Impress: PDF to PPTX/ODP (converter "pdfslides"); upstream installs only Writer, Calc, Draw
# python3-uno: engines/pdf2slides.py drives LibreOffice to embed the fonts in the presentation
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-impress-nogui python3-uno \
  && rm -rf /var/lib/apt/lists/*

RUN pipx inject markitdown "pymupdf==1.28.2" "openai>=1.40" && \
  /opt/pipx/venvs/markitdown/bin/python -c "import pymupdf, openai, markitdown"
COPY engines/ /app/engines/

COPY --from=base /app/public/ /app/public/
COPY --from=base /app/dist/convertx /app/convertx

# Output folders; compose mounts the Windows folders here
RUN mkdir -p /out/convert /out/downloads && chown convertx:convertx /out/convert /out/downloads
ENV CONVERT_OUTPUT_DIR=/out/convert
ENV DOWNLOAD_OUTPUT_DIR=/out/downloads

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 3000/tcp
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fs http://localhost:3000/healthcheck || exit 1
# used for calibre
ENV QTWEBENGINE_CHROMIUM_FLAGS="--no-sandbox"
ENV NODE_ENV=production
ENTRYPOINT [ "/entrypoint.sh" ]
CMD [ "/app/convertx" ]

# test stage that includes Bun for running tests if needed
FROM release AS test
COPY --from=base /usr/local/bin/bun /usr/local/bin/bun

# default target remains release
FROM release
