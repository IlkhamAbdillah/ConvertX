import { Elysia, t } from "elysia";

import { getCategory, isCategoryId } from "../categories";
import { BaseHtml } from "../components/base";
import { Icon, TopBar } from "../components/ui";
import { CONVERT_OUTPUT_LABEL } from "../helpers/env";

const VIEWS: { id: string; label: string; mobileOnly?: boolean }[] = [
  { id: "files", label: "File", mobileOnly: true },
  { id: "source", label: "Sumber" },
  { id: "both", label: "Keduanya" },
  { id: "result", label: "Hasil" },
];

const paneHead = `
  flex h-11 shrink-0 items-center gap-2 border-b border-neutral-800 px-3 text-sm
`;

/**
 * Workspace of one category, laid out like Overleaf: the uploaded files on the left, the selected
 * file in the middle, conversion options and the converted file on the right. Filled in by
 * public/workspace.ts.
 */
export const workspace = new Elysia().get(
  "/convert/:category",
  ({ params, redirect }) => {
    if (!isCategoryId(params.category)) return redirect("/");
    const category = getCategory(params.category);
    return (
      <BaseHtml
        page="workspace"
        title={`${category.label} · ConvertX`}
        data={{ category: category.id, "output-label": CONVERT_OUTPUT_LABEL }}
      >
        <div class="flex h-dvh flex-col">
          <TopBar active={category.id}>
            <div
              id="view-toggle"
              role="group"
              aria-label="Tampilan"
              class="
                flex shrink-0 gap-0.5 rounded-lg border border-neutral-800 bg-neutral-900 p-0.5
              "
            >
              {VIEWS.map((view) => (
                <button
                  type="button"
                  data-view={view.id}
                  title={view.label}
                  aria-pressed="false"
                  class={`
                    flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs
                    text-neutral-400 transition-colors
                    hover:text-neutral-100
                    aria-pressed:bg-accent-600 aria-pressed:text-contrast
                    ${view.mobileOnly ? "md:hidden" : ""}
                    ${view.id === "both" ? "max-md:hidden" : ""}
                  `}
                >
                  <span safe>{view.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              class={`
                hidden shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs
                text-neutral-400 transition-colors
                hover:bg-neutral-800 hover:text-neutral-100
                lg:flex
              `}
              data-copy={CONVERT_OUTPUT_LABEL}
              title={CONVERT_OUTPUT_LABEL}
            >
              <Icon name="folder" class="size-4 text-accent-400" />
              Salin folder hasil
            </button>
          </TopBar>

          <div id="workspace" class="min-h-0 flex-1" data-view="both">
            <aside id="pane-files" class="flex min-h-0 flex-col border-r border-neutral-800">
              <div class={paneHead}>
                <span id="files-count" class="font-medium text-neutral-300">
                  File
                </span>
                <label
                  class={`
                    ml-auto flex cursor-pointer items-center gap-1 rounded-md bg-accent-600 px-2
                    py-1 text-xs font-medium text-contrast transition-colors
                    hover:bg-accent-500
                  `}
                >
                  <Icon name="plus" class="size-3.5" />
                  Tambah
                  <input
                    id="ws-input"
                    type="file"
                    multiple
                    class="sr-only"
                    accept={category.extensions.map((ext) => `.${ext}`).join(",")}
                  />
                </label>
              </div>
              <ul
                id="file-tree"
                class={`
                  scrollbar-thin min-h-0 flex-1 scrollbar-thumb-neutral-700
                  scrollbar-track-transparent overflow-y-auto p-2
                `}
              />
              <div class="border-t border-neutral-800 p-2">
                <button type="button" id="clear-files" class="w-full btn-ghost">
                  Hapus semua file
                </button>
              </div>
            </aside>

            <main id="pane-source" class="flex min-h-0 min-w-0 flex-col">
              <div id="source-head" class={paneHead} />
              <div id="source-body" class="relative min-h-0 flex-1" />
            </main>

            <div
              id="splitter"
              class={`
                cursor-col-resize bg-neutral-800/60 transition-colors
                hover:bg-accent-500/60
              `}
              role="separator"
              aria-orientation="vertical"
              title="Geser untuk mengubah lebar"
            />

            <section id="pane-result" class="flex min-h-0 min-w-0 flex-col">
              <div id="picker" class="shrink-0 border-b border-neutral-800" />
              <div id="result-head" class={paneHead} />
              <div id="result-body" class="relative min-h-0 flex-1" />
            </section>
          </div>
        </div>

        <div
          id="drop-overlay"
          class={`
            pointer-events-none fixed inset-0 z-40 hidden items-center justify-center
            bg-neutral-950/80 backdrop-blur-sm
          `}
        >
          <div
            class={`
              flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-accent-400
              px-16 py-12 text-accent-300
            `}
          >
            <Icon name="upload" class="size-10" />
            <span class="text-lg">Lepaskan untuk menambahkan</span>
          </div>
        </div>
      </BaseHtml>
    );
  },
  { params: t.Object({ category: t.String() }) },
);
