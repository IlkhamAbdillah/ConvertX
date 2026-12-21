import { Elysia } from "elysia";

import { BaseHtml } from "../components/base";
import { Icon, TopBar } from "../components/ui";
import { VIDEO_QUALITIES } from "../downloaders/ytdlp";
import { DOWNLOAD_OUTPUT_LABEL } from "../helpers/env";

const QUALITY_LABELS: Record<string, string> = {
  best: "Terbaik",
  "2160": "2160p (4K)",
  "1440": "1440p",
  "1080": "1080p",
  "720": "720p",
  "480": "480p",
  "360": "360p",
};

/** Download from a URL with yt-dlp (MP3/MP4). Driven by public/download.ts. */
export const download = new Elysia().get("/download", () => (
  <BaseHtml page="download" title="Download · ConvertX">
    <TopBar active="download">
      <div
        class={`
          flex shrink-0 items-center gap-1 rounded-full border border-neutral-800 bg-neutral-900/70
          py-0.5 pr-0.5 pl-3 text-xs
        `}
      >
        <span class="text-neutral-500">yt-dlp</span>
        <code id="ytdlp-version" class="text-neutral-200">
          …
        </code>
        <select
          id="ytdlp-channel"
          class={`
            ml-1 cursor-pointer rounded-full bg-transparent p-1 text-neutral-400
            hover:text-neutral-100
            focus:outline-none
          `}
          aria-label="Channel update yt-dlp"
        >
          <option value="stable">stable</option>
          <option value="nightly">nightly</option>
        </select>
        <button
          type="button"
          id="ytdlp-update"
          title="Update yt-dlp"
          class={`
            flex cursor-pointer items-center gap-1.5 rounded-full bg-neutral-800 px-3 py-1
            text-neutral-200 transition-colors
            hover:bg-accent-600 hover:text-contrast
            disabled:cursor-wait disabled:opacity-50
          `}
        >
          <Icon name="refresh" class="size-3.5" />
          <span id="ytdlp-update-label" class="max-sm:hidden">
            Update
          </span>
        </button>
      </div>
    </TopBar>

    <div
      class="
        mx-auto w-full max-w-3xl px-4 py-8
        sm:py-12
      "
    >
      <div
        class={`
          rounded-2xl border border-neutral-800 bg-neutral-900/70 p-4 shadow-xl shadow-black/20
          sm:p-6
        `}
      >
        <form id="download-form" class="flex flex-col gap-4">
          <div class="relative">
            <span
              class={`pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-neutral-500`}
            >
              <Icon name="link" />
            </span>
            <input
              id="download-url"
              type="url"
              required
              placeholder="https://…"
              aria-label="URL"
              class="w-full field py-3 pr-4 pl-11"
            />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <div
              class="flex gap-1 rounded-lg border border-neutral-800 bg-neutral-950/50 p-1"
              role="radiogroup"
              aria-label="Format"
            >
              {["mp3", "mp4"].map((format) => (
                <label
                  class={`
                    cursor-pointer rounded-md px-5 py-1.5 text-sm font-medium text-neutral-400
                    transition-colors
                    hover:text-neutral-100
                    has-checked:bg-accent-600 has-checked:text-contrast
                    has-focus-visible:ring-2 has-focus-visible:ring-accent-400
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
              class="hidden cursor-pointer field px-3 py-2 text-sm"
            >
              {VIDEO_QUALITIES.map((quality) => (
                <option value={quality} safe>
                  {QUALITY_LABELS[quality] ?? quality}
                </option>
              ))}
            </select>
          </div>
          <div class="flex items-center gap-2.5 rounded-lg bg-neutral-950/50 px-3 py-2 text-sm">
            <span class="shrink-0 text-accent-400" title="Folder hasil">
              <Icon name="folder" />
            </span>
            <code
              class="min-w-0 flex-1 truncate text-neutral-300"
              title={DOWNLOAD_OUTPUT_LABEL}
              safe
            >
              {DOWNLOAD_OUTPUT_LABEL}
            </code>
            <button type="button" class="shrink-0 btn-ghost" data-copy={DOWNLOAD_OUTPUT_LABEL}>
              Salin
            </button>
          </div>
          <button
            type="submit"
            id="download-button"
            class="
              btn-primary
              disabled:cursor-wait disabled:opacity-60
            "
          >
            Unduh
          </button>
        </form>
      </div>

      <section id="download-jobs-section" class="mt-6 hidden">
        <ul id="download-jobs" class="flex flex-col gap-3" />
        <div class="mt-2 flex justify-end">
          <button type="button" id="clear-jobs" class="btn-ghost">
            Sembunyikan yang selesai
          </button>
        </div>
      </section>
    </div>
  </BaseHtml>
));
