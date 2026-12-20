import { Elysia } from "elysia";

import { ASSET_VERSION, BaseHtml } from "../components/base";
import { VIDEO_QUALITIES } from "../downloaders/ytdlp";
import { CONVERT_OUTPUT_LABEL, DOWNLOAD_OUTPUT_LABEL } from "../helpers/env";

const QUALITY_LABELS: Record<string, string> = {
  best: "Terbaik",
  "2160": "2160p (4K)",
  "1440": "1440p",
  "1080": "1080p",
  "720": "720p",
  "480": "480p",
  "360": "360p",
};

const OutputPath = ({ label, path }: { label: string; path: string }) => (
  <div
    class={`flex items-center gap-2 rounded-md bg-neutral-950/60 px-3 py-2 text-sm text-neutral-400`}
  >
    <span class="shrink-0" safe>
      {label}
    </span>
    <code class="min-w-0 flex-1 truncate text-neutral-200" title={path} safe>
      {path}
    </code>
    <button
      type="button"
      class={`
        shrink-0 cursor-pointer rounded-sm px-2 py-1 text-xs text-neutral-400
        hover:bg-neutral-800 hover:text-neutral-200
      `}
      data-copy={path}
    >
      Salin
    </button>
  </div>
);

const Tab = ({ id, label, selected }: { id: string; label: string; selected: boolean }) => (
  <button
    type="button"
    role="tab"
    id={`tab-${id}`}
    aria-controls={`panel-${id}`}
    aria-selected={selected ? "true" : "false"}
    data-tab={id}
    class={`
      flex-1 cursor-pointer rounded-md px-4 py-2 text-sm font-medium text-neutral-400
      transition-colors
      hover:text-neutral-200
      aria-selected:bg-neutral-800 aria-selected:text-neutral-100
    `}
    safe
  >
    {label}
  </button>
);

const JobList = ({ id }: { id: string }) => (
  <section class="mt-8">
    <div class="mb-3 flex items-center justify-between">
      <h2 class="text-sm font-semibold tracking-wide text-neutral-400 uppercase">Riwayat sesi</h2>
      <button
        type="button"
        class={`
          cursor-pointer text-xs text-neutral-500
          hover:text-neutral-300
        `}
        data-clear-jobs={id}
      >
        Sembunyikan yang selesai
      </button>
    </div>
    <ul id={id} class="flex flex-col gap-3" />
    <p id={`${id}-empty`} class="text-sm text-neutral-500">
      Belum ada.
    </p>
  </section>
);

export const root = new Elysia().get("/", () => (
  <BaseHtml>
    <>
      <div class="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        <header class="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-baseline gap-2">
            <h1 class="text-2xl font-bold text-neutral-100">ConvertX</h1>
            <span class="text-sm text-accent-500">personal</span>
          </div>
          <div class="flex items-center gap-2 text-sm">
            <span class="text-neutral-500">yt-dlp</span>
            <code id="ytdlp-version" class="text-neutral-300">
              …
            </code>
            <select
              id="ytdlp-channel"
              class="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-neutral-300"
              aria-label="Channel update yt-dlp"
            >
              <option value="stable">stable</option>
              <option value="nightly">nightly</option>
            </select>
            <button
              type="button"
              id="ytdlp-update"
              class={`
                cursor-pointer rounded-md border border-neutral-700 px-3 py-1 text-neutral-300
                transition-colors
                hover:border-accent-500 hover:text-accent-400
                disabled:cursor-wait disabled:opacity-50
              `}
            >
              Update
            </button>
          </div>
        </header>

        <div
          role="tablist"
          class="mb-6 flex gap-1 rounded-lg bg-neutral-950/60 p-1"
          aria-label="Mode"
        >
          <Tab id="convert" label="Convert file" selected />
          <Tab id="download" label="Download dari URL" selected={false} />
        </div>

        <section id="panel-convert" role="tabpanel" aria-labelledby="tab-convert">
          <label
            id="dropzone"
            class={`
              flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2
              border-dashed border-neutral-700 bg-neutral-950/30 px-4 py-10 text-center
              transition-colors
              hover:border-neutral-500
              data-[over=true]:border-accent-500 data-[over=true]:bg-accent-500/5
            `}
          >
            <span class="text-neutral-200">Tarik file ke sini atau klik untuk memilih</span>
            <span class="text-sm text-neutral-500">Bisa beberapa file sekaligus</span>
            <input id="file-input" type="file" multiple class="sr-only" />
          </label>

          <ul id="file-list" class="mt-4 flex flex-col gap-1" />

          <div id="target-section" class="mt-6 hidden">
            <div class="mb-2 flex items-center justify-between gap-4">
              <h2 class="text-sm font-semibold text-neutral-300">Format tujuan</h2>
              <input
                id="target-search"
                type="search"
                placeholder="Cari format atau converter…"
                class={`
                  w-56 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm
                  text-neutral-200 placeholder-neutral-500
                  focus:border-accent-500 focus:outline-none
                `}
              />
            </div>
            <div
              id="target-list"
              class={`
                scrollbar-thin flex max-h-80 scrollbar-thumb-neutral-700 scrollbar-track-transparent
                flex-col gap-3 overflow-y-auto rounded-lg bg-neutral-950/40 p-3
              `}
            />
          </div>

          <div class="mt-6 flex flex-col gap-3">
            <OutputPath label="Hasil ke" path={CONVERT_OUTPUT_LABEL} />
            <button
              type="button"
              id="convert-button"
              disabled
              class={`
                cursor-pointer rounded-md bg-accent-500 px-4 py-3 font-semibold text-contrast
                transition-colors
                hover:bg-accent-400
                disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500
              `}
            >
              Pilih file dulu
            </button>
          </div>

          <JobList id="convert-jobs" />
        </section>

        <section id="panel-download" role="tabpanel" aria-labelledby="tab-download" class="hidden">
          <form id="download-form" class="flex flex-col gap-4">
            <input
              id="download-url"
              type="url"
              required
              placeholder="https://…"
              class={`
                w-full rounded-md border border-neutral-700 bg-neutral-900 px-4 py-3
                text-neutral-100 placeholder-neutral-500
                focus:border-accent-500 focus:outline-none
              `}
            />
            <div class="flex flex-wrap items-center gap-3">
              <div class="flex gap-1 rounded-md bg-neutral-950/60 p-1" role="radiogroup">
                {["mp3", "mp4"].map((format) => (
                  <label
                    class={`
                      cursor-pointer rounded-sm px-4 py-1.5 text-sm font-medium text-neutral-400
                      has-checked:bg-neutral-800 has-checked:text-neutral-100
                    `}
                  >
                    <input
                      type="radio"
                      name="format"
                      value={format}
                      checked={format === "mp3"}
                      class="sr-only"
                    />
                    <span safe>{format.toUpperCase()}</span>
                  </label>
                ))}
              </div>
              <select
                id="download-quality"
                name="quality"
                aria-label="Resolusi video"
                class={`
                  hidden rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm
                  text-neutral-200
                `}
              >
                {VIDEO_QUALITIES.map((quality) => (
                  <option value={quality} safe>
                    {QUALITY_LABELS[quality] ?? quality}
                  </option>
                ))}
              </select>
            </div>
            <OutputPath label="Simpan ke" path={DOWNLOAD_OUTPUT_LABEL} />
            <button
              type="submit"
              id="download-button"
              class={`
                cursor-pointer rounded-md bg-accent-500 px-4 py-3 font-semibold text-contrast
                transition-colors
                hover:bg-accent-400
                disabled:cursor-wait disabled:opacity-60
              `}
            >
              Unduh
            </button>
          </form>

          <JobList id="download-jobs" />
        </section>
      </div>

      <div
        id="toasts"
        class="pointer-events-none fixed right-4 bottom-4 flex max-w-sm flex-col gap-2"
        aria-live="polite"
      />
      <script src={`/app.js?v=${ASSET_VERSION}`} defer />
    </>
  </BaseHtml>
));
