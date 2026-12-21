// File categories of the UI. Pure (no Node APIs): the client bundles this file too.

export type CategoryId = "dokumen" | "gambar" | "audio" | "video" | "data" | "lainnya";

export type Category = {
  id: CategoryId;
  label: string;
  /** Input extensions (lowercase, without dot). Empty for "lainnya": everything else. */
  extensions: readonly string[];
  /** Targets shown first, in this order (normalized names, see targetKey in public/lib.ts). */
  popular: readonly string[];
};

const words = (s: string) => s.trim().split(/\s+/);

export const CATEGORIES: readonly Category[] = [
  {
    id: "dokumen",
    label: "Dokumen",
    extensions: words(`
      pdf doc docx docm dot dotx dotm odt ott fodt rtf txt md markdown html htm xhtml tex latex
      epub mobi azw3 azw4 fb2 lit lrf pdb pml rb snb tcr htlz chm djvu djv cbz cbr cbt cba cb7
      pptx pptm potx xlsx xlsm xltx xltm xls ods rst org ipynb typst docbook textile mediawiki
      dokuwiki wpd wps wpt wri hwp pages abw zabw cwk lwp sxw sdw stw psw mw mcw mwd wn 602 dvi xdv
      ps
    `),
    popular: words("pdf docx odt markdown html txt rtf epub pptx xlsx png jpeg"),
  },
  {
    id: "gambar",
    label: "Gambar",
    extensions: words(`
      png jpg jpeg jfif webp gif bmp tif tiff heic heif hif avif avci jxl svg svgz ico cur psd psb
      xcf raw cr2 cr3 crw nef nrw arw srf sr2 dng orf raf rw2 pef x3f erf kdc mrw 3fr exr hdr tga
      qoi apng jp2 j2k jpx pbm pgm ppm pnm pam pcx eps ai emf wmf dds
    `),
    popular: words("png jpeg webp avif gif tiff heic jxl svg ico bmp pdf"),
  },
  {
    id: "audio",
    label: "Audio",
    extensions: words(`
      mp3 wav flac m4a m4b aac ogg oga opus wma aif aiff aifc amr ape mka mid midi ac3 eac3 dts wv
      caf au spx tta
    `),
    popular: words("mp3 m4a wav flac ogg opus aac wma"),
  },
  {
    id: "video",
    label: "Video",
    extensions: words(`
      mp4 mkv webm mov avi wmv flv m4v 3gp 3g2 mpeg mpg ts m2ts vob f4v asf mxf y4m h264
      hevc
    `),
    popular: words("mp4 mkv webm mov avi gif mp3 m4a wav"),
  },
  {
    id: "data",
    label: "Data",
    extensions: words("json yaml toml xml csv tsv"),
    popular: words("json yaml toml csv xml xlsx markdown"),
  },
  {
    id: "lainnya",
    label: "Lainnya",
    extensions: [],
    popular: words("obj stl glb gltf fbx eml csv srt vtt"),
  },
];

const byExtension = new Map<string, CategoryId>();
for (const category of CATEGORIES) {
  for (const ext of category.extensions) byExtension.set(ext, category.id);
}

export const isCategoryId = (id: string): id is CategoryId =>
  CATEGORIES.some((category) => category.id === id);

export const getCategory = (id: CategoryId): Category =>
  CATEGORIES.find((category) => category.id === id)!;

/** Last extension of a file name, lowercased; "" when there is none. */
export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot <= 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

export const categoryOf = (fileName: string): CategoryId =>
  byExtension.get(extensionOf(fileName)) ?? "lainnya";

const OFFICE = new Set(
  words(`
    doc docx docm dot dotx dotm odt ott fodt rtf txt wpd wps wpt wri hwp pages abw zabw cwk lwp
    sxw sdw stw xls xlsx xlsm xltx xltm ods tsv
  `),
);
const EBOOK = new Set(
  words("epub mobi azw3 azw4 fb2 lit lrf pdb pml rb snb tcr htlz chm cbz cbr cbt cba cb7"),
);

/**
 * Converters to offer first for a file, before the server's general priority order. The registry
 * order is right for most inputs, but e.g. puts ImageMagick before FFmpeg for video and Calibre
 * before LibreOffice for Word files.
 */
export function preferredEngines(fileName: string): string[] {
  const ext = extensionOf(fileName);
  // the same render as the preview (src/converters/rendered.ts)
  if (renderedPreview(fileName)) return ["rendered"];
  if (OFFICE.has(ext)) return ["libreoffice"];
  if (EBOOK.has(ext)) return ["calibre"];
  switch (categoryOf(fileName)) {
    case "gambar":
      return ["vips", "imagemagick"];
    case "audio":
    case "video":
      return ["ffmpeg"];
    default:
      return [];
  }
}

/** How a browser can show a file by itself. */
export type NativePreview = "pdf" | "image" | "audio" | "video" | "text" | "html";

const NATIVE: Record<NativePreview, string[]> = {
  pdf: ["pdf"],
  image: words("png jpg jpeg jfif gif webp avif bmp ico svg apng"),
  audio: words("mp3 wav ogg oga opus m4a aac flac weba"),
  video: words("mp4 m4v webm ogv mov mkv"),
  html: words("html htm xhtml"),
  text: words(`
    txt md markdown csv tsv json yaml yml toml xml tex latex rst org srt vtt ass ssa log ini
    eml vcf ipynb typst textile mediawiki dokuwiki bib ris adoc asciidoc obj
  `),
};

const nativeByExtension = new Map<string, NativePreview>();
for (const [kind, exts] of Object.entries(NATIVE) as [NativePreview, string[]][]) {
  for (const ext of exts) nativeByExtension.set(ext, kind);
}

/** How the browser can show the file as it is, or undefined when the server has to help. */
export const nativePreview = (fileName: string): NativePreview | undefined =>
  nativeByExtension.get(extensionOf(fileName));

/** Source formats shown rendered (with a switch to the source): Markdown as HTML, LaTeX as PDF. */
export type RenderedPreview = "markdown" | "latex";

export function renderedPreview(fileName: string): RenderedPreview | undefined {
  const ext = extensionOf(fileName);
  if (ext === "md" || ext === "markdown") return "markdown";
  if (ext === "tex" || ext === "latex") return "latex";
  return undefined;
}

/** Content types for the formats a browser shows itself. Everything else is a download. */
export function contentTypeFor(fileName: string): string | undefined {
  const ext = extensionOf(fileName);
  const kind = nativeByExtension.get(ext);
  if (!kind) return undefined;
  if (kind === "text" || kind === "html") return "text/plain; charset=utf-8";
  const special: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jfif: "image/jpeg",
    svg: "image/svg+xml",
    ico: "image/x-icon",
    mp3: "audio/mpeg",
    oga: "audio/ogg",
    opus: "audio/ogg",
    m4a: "audio/mp4",
    weba: "audio/webm",
    m4v: "video/mp4",
    ogv: "video/ogg",
    // Chromium plays most of these through its mp4 and webm (matroska) demuxers
    mov: "video/mp4",
    mkv: "video/webm",
  };
  return special[ext] ?? `${kind}/${ext}`;
}
