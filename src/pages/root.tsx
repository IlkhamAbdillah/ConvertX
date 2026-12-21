import { Elysia } from "elysia";

import { CATEGORIES, type CategoryId } from "../categories";
import { BaseHtml } from "../components/base";
import { CATEGORY_TINT, Icon, Logo } from "../components/ui";
import type { IconName } from "../icons";

/** Formats shown on the category cards. */
const SAMPLES: Record<CategoryId, string[]> = {
  dokumen: ["pdf", "docx", "pptx", "xlsx", "epub", "md"],
  gambar: ["png", "jpg", "webp", "heic", "svg", "gif"],
  audio: ["mp3", "wav", "flac", "m4a", "ogg"],
  video: ["mp4", "mkv", "mov", "webm", "avi"],
  data: ["json", "yaml", "toml", "csv", "xml"],
  lainnya: ["obj", "stl", "vcf", "msg", "srt"],
};

const CategoryCard = ({
  href,
  icon,
  label,
  samples,
  countId,
}: {
  href: string;
  icon: IconName;
  label: string;
  samples: string[];
  countId?: string;
}) => (
  <a
    href={href}
    class={`
      group relative flex flex-col gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/70 p-5
      transition-all
      hover:-translate-y-0.5 hover:border-accent-500/60 hover:bg-neutral-900 hover:shadow-xl
      hover:shadow-accent-600/10
    `}
  >
    <div class="flex items-center gap-3">
      <span
        class={`
          flex size-11 items-center justify-center rounded-xl
          ${CATEGORY_TINT[icon as CategoryId] ?? CATEGORY_TINT.download}
        `}
      >
        <Icon name={icon} class="size-5" />
      </span>
      <span class="text-lg font-semibold text-neutral-50" safe>
        {label}
      </span>
      {countId ? (
        <span
          id={countId}
          class="hidden rounded-full bg-accent-600 px-2 py-0.5 text-xs font-semibold text-contrast"
        />
      ) : (
        ""
      )}
      <span
        class={`
          ml-auto text-neutral-600 transition-colors
          group-hover:text-accent-400
        `}
      >
        <Icon name="arrow" />
      </span>
    </div>
    <div class="flex flex-wrap gap-1.5">
      {samples.map((ext) => (
        <span
          class="rounded-md bg-neutral-800/80 px-2 py-0.5 font-mono text-xs text-neutral-400"
          safe
        >
          {ext}
        </span>
      ))}
    </div>
  </a>
);

export const root = new Elysia().get("/", () => (
  <BaseHtml page="home">
    <div
      class="
        mx-auto w-full max-w-5xl px-4 py-10
        sm:py-14
      "
    >
      <header class="mb-8 flex items-center gap-3">
        <Logo />
        <h1 class="text-xl font-semibold tracking-tight text-neutral-50">ConvertX</h1>
      </header>

      <label
        id="home-drop"
        class={`
          group mb-8 flex cursor-pointer items-center justify-center gap-4 rounded-2xl border-2
          border-dashed border-neutral-700 bg-neutral-900/40 px-6 py-8 text-center transition-colors
          hover:border-accent-500/70 hover:bg-accent-500/5
          data-[over=true]:border-accent-400 data-[over=true]:bg-accent-500/10
        `}
      >
        <span
          class={`
            flex size-12 shrink-0 items-center justify-center rounded-full bg-accent-500/15
            text-accent-400
          `}
        >
          <Icon name="upload" class="size-6" />
        </span>
        <span id="home-drop-label" class="text-neutral-200">
          Tarik file ke sini atau klik untuk memilih
        </span>
        <input id="home-input" type="file" multiple class="sr-only" />
      </label>

      <div
        class="
          grid gap-4
          sm:grid-cols-2
          lg:grid-cols-3
        "
      >
        {CATEGORIES.map((category) => (
          <CategoryCard
            href={`/convert/${category.id}`}
            icon={category.id}
            label={category.label}
            samples={SAMPLES[category.id]}
            countId={`count-${category.id}`}
          />
        ))}
        <CategoryCard
          href="/download"
          icon="download"
          label="Download dari URL"
          samples={["mp3", "mp4"]}
        />
      </div>
    </div>
  </BaseHtml>
));
