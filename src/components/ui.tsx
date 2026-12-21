import type { Children } from "@kitajs/html";

import { CATEGORIES, type CategoryId } from "../categories";
import { type IconName, iconSvg } from "../icons";

export const Icon = ({ name, class: className }: { name: IconName; class?: string | undefined }) =>
  iconSvg(name, className);

export const Logo = ({ class: className = "size-8" }: { class?: string }) => (
  <svg viewBox="0 0 32 32" class={className} aria-hidden="true">
    <defs>
      <linearGradient id="logo-gradient" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#60a5fa" />
        <stop offset="1" stop-color="#1d4ed8" />
      </linearGradient>
    </defs>
    <rect width="32" height="32" rx="8" fill="url(#logo-gradient)" />
    <path
      d="M9 11.5h13.5M18.5 7.5l4 4-4 4M23 20.5H9.5M13.5 16.5l-4 4 4 4"
      fill="none"
      stroke="#fff"
      stroke-width="2.6"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
);

/** Icon tile colors per category (all within the blue theme). */
export const CATEGORY_TINT: Record<CategoryId | "download", string> = {
  dokumen: "bg-blue-500/15 text-blue-300",
  gambar: "bg-sky-500/15 text-sky-300",
  audio: "bg-indigo-500/15 text-indigo-300",
  video: "bg-violet-500/15 text-violet-300",
  data: "bg-cyan-500/15 text-cyan-300",
  lainnya: "bg-slate-500/20 text-slate-300",
  download: "bg-blue-600/20 text-blue-200",
};

/** Slim bar on top of the workspace and download pages: home, categories, download. */
export const TopBar = ({
  active,
  children,
}: {
  active: CategoryId | "download";
  children?: Children;
}) => (
  <header
    class={`
      flex h-12 shrink-0 items-center gap-2 border-b border-neutral-800 bg-neutral-950/80 px-3
      backdrop-blur-sm
    `}
  >
    <a href="/" class="flex shrink-0 items-center gap-2 rounded-md pr-2" title="Beranda">
      <Logo class="size-7" />
      <span
        class="
          hidden font-semibold text-neutral-50
          lg:inline
        "
      >
        ConvertX
      </span>
    </a>
    <nav class="scrollbar-none flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
      {[
        ...CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
        { id: "download", label: "Download" },
      ].map(({ id, label }) => (
        <a
          href={id === "download" ? "/download" : `/convert/${id}`}
          aria-current={id === active ? "page" : "false"}
          class={`
            flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-neutral-400
            transition-colors
            hover:bg-neutral-800/70 hover:text-neutral-100
            aria-[current=page]:bg-accent-600/20 aria-[current=page]:text-accent-300
          `}
        >
          <Icon name={id as IconName} />
          <span
            class="
              hidden
              md:inline
            "
            safe
          >
            {label}
          </span>
        </a>
      ))}
    </nav>
    {children}
  </header>
);
