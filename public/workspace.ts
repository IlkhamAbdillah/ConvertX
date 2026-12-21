// Workspace of one category (src/pages/workspace.tsx): uploaded files on the left, the selected file
// in the middle, conversion options and the converted file on the right.

import { CATEGORIES, type CategoryId, getCategory, preferredEngines } from "../src/categories";
import type { IconName } from "../src/icons";
import type { Job } from "../src/jobs";
import {
  api,
  byId,
  errorText,
  h,
  icon,
  onPageDrop,
  postJson,
  spinner,
  toast,
  type Upload,
  uploadFiles,
} from "./dom";
import {
  engineLabel,
  extensionKey,
  filterTargets,
  formatBytes,
  joinLabel,
  sizeChange,
  splitPopular,
  supports,
  type TargetMap,
  type TargetOption,
  targetOptions,
  preferEngines,
} from "./lib";
import { message, renderPreview } from "./preview";

type View = "files" | "source" | "both" | "result";
type OutputRef = { jobId: string; name: string };

export function initWorkspace() {
  const category = document.body.dataset.category as CategoryId;
  const outputLabel = document.body.dataset.outputLabel ?? "";
  const { popular } = getCategory(category);

  const ws = byId("workspace");
  const tree = byId("file-tree");
  const filesCount = byId("files-count");
  const input = byId<HTMLInputElement>("ws-input");
  const sourceHead = byId("source-head");
  const sourceBody = byId("source-body");
  const picker = byId("picker");
  const resultHead = byId("result-head");
  const resultBody = byId("result-body");
  const splitter = byId("splitter");
  const overlay = byId("drop-overlay");

  // ---------- state ----------

  let uploads: Upload[] = [];
  let selectedId: string | undefined;
  /** Files being uploaded right now (shown at the top of the tree). */
  let uploading: { names: string[]; percent: number } | undefined;
  const jobs = new Map<string, Job>();
  const streams = new Map<string, EventSource>();
  /** Jobs started on this page: their result is shown as soon as it is ready. */
  const startedHere = new Set<string>();
  const targetMaps = new Map<string, TargetMap>();
  const targetRequests = new Map<string, Promise<TargetMap>>();
  /** Chosen format and engine per upload. */
  const choices = new Map<string, { key: string; converter: string }>();
  /** Output the user picked in the tree per upload (default: the newest). */
  const shownOutput = new Map<string, OutputRef>();
  /** Page of a multi-file output (e.g. one PNG per PDF page) per job+file. */
  const outputPage = new Map<string, number>();
  let applyAll = false;
  let showOthers = false;
  let otherQuery = "";
  let renderedSource = "";
  let renderedResult = "";

  const selected = () => uploads.find((u) => u.id === selectedId);
  /** The formats a file can become, with the best converter for that kind of file first. */
  const optionsFor = (upload: Upload) =>
    preferEngines(targetOptions(targetMaps.get(upload.id) ?? {}), preferredEngines(upload.name));
  const fileUrl = (u: Upload) => `/api/uploads/${u.id}/file`;
  const outputUrl = (o: OutputRef) => `/api/jobs/${o.jobId}/files/${encodeURIComponent(o.name)}`;

  /** Convert jobs of an upload, newest first, with the job's entry for that upload. */
  const jobsOf = (uploadId: string) =>
    [...jobs.values()]
      .filter((job) => job.files.some((f) => f.uploadId === uploadId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((job) => ({ job, file: job.files.find((f) => f.uploadId === uploadId)! }));

  // ---------- layout: view toggle and splitter ----------

  const viewButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("#view-toggle [data-view]"),
  );
  function setView(view: View) {
    ws.dataset.view = view;
    for (const b of viewButtons) b.setAttribute("aria-pressed", String(b.dataset.view === view));
    if (view !== "files") localStorage.setItem("ws-view", view);
  }
  for (const button of viewButtons) {
    button.addEventListener("click", () => setView(button.dataset.view as View));
  }
  const isPhone = () => window.matchMedia("(width < 48rem)").matches;
  setView((localStorage.getItem("ws-view") as View | null) ?? "both");

  const savedSplit = Number(localStorage.getItem("ws-split"));
  if (savedSplit > 0) ws.style.setProperty("--split", `${savedSplit}fr`);
  splitter.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    splitter.setPointerCapture(event.pointerId);
    ws.classList.add("select-none", "[&_iframe]:pointer-events-none");
    const source = byId("pane-source").getBoundingClientRect();
    const result = byId("pane-result").getBoundingClientRect();
    const total = source.width + result.width;
    const move = (e: PointerEvent) => {
      const left = Math.min(Math.max(e.clientX - source.left, total * 0.2), total * 0.8);
      const ratio = left / (total - left);
      ws.style.setProperty("--split", `${ratio}fr`);
      localStorage.setItem("ws-split", String(ratio));
    };
    const up = () => {
      splitter.removeEventListener("pointermove", move);
      splitter.removeEventListener("pointerup", up);
      ws.classList.remove("select-none", "[&_iframe]:pointer-events-none");
    };
    splitter.addEventListener("pointermove", move);
    splitter.addEventListener("pointerup", up);
  });

  // ---------- uploads ----------

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    uploading = { names: files.map((f) => f.name), percent: 0 };
    renderTree();
    try {
      const added = await uploadFiles(files, (percent) => {
        if (uploading) uploading.percent = percent;
        renderTree();
      });
      const here = added.filter((u) => u.category === category);
      const elsewhere = added.filter((u) => u.category !== category);
      uploads.push(...here);
      for (const u of here) void loadTargets(u);
      if (here[0]) select(here[0].id);
      for (const id of new Set(elsewhere.map((u) => u.category))) {
        const other = CATEGORIES.find((c) => c.id === id);
        const names = elsewhere.filter((u) => u.category === id).map((u) => u.name);
        toast(`${names.join(", ")} went to ${other?.label ?? id}`, "info", {
          href: `/convert/${id}`,
          label: "Open",
        });
      }
    } catch (error) {
      toast(`Upload failed: ${errorText(error)}`, "error");
    } finally {
      uploading = undefined;
      renderAll();
    }
  }

  async function removeUpload(upload: Upload) {
    try {
      await api(`/api/uploads/${upload.id}`, { method: "DELETE" });
    } catch (error) {
      toast(errorText(error), "error");
    }
    const index = uploads.indexOf(upload);
    uploads = uploads.filter((u) => u !== upload);
    if (selectedId === upload.id) {
      selectedId = (uploads[index] ?? uploads[index - 1])?.id;
    }
    renderAll();
  }

  input.addEventListener("change", () => {
    void addFiles(Array.from(input.files ?? []));
    input.value = "";
  });
  onPageDrop(
    (files) => void addFiles(files),
    (over) => {
      overlay.classList.toggle("hidden", !over);
      overlay.classList.toggle("flex", over);
    },
  );
  byId("clear-files").addEventListener("click", async () => {
    if (uploads.length === 0) return;
    if (
      !confirm(
        `Remove ${uploads.length} ${uploads.length === 1 ? "file" : "files"} from the list? Converted files are kept.`,
      )
    )
      return;
    for (const upload of [...uploads]) await removeUpload(upload);
  });

  // ---------- targets ----------

  function loadTargets(upload: Upload): Promise<TargetMap> {
    const key = extensionKey(upload.name);
    let request = targetRequests.get(key);
    if (!request) {
      request = key
        ? api<TargetMap>(`/api/targets?file=${encodeURIComponent(upload.name)}`)
        : Promise.resolve({});
      targetRequests.set(key, request);
    }
    return request.then((map) => {
      const first = !targetMaps.has(upload.id);
      targetMaps.set(upload.id, map);
      applySavedChoice(upload);
      if (first && (upload.id === selectedId || applyAll)) renderPicker();
      return map;
    });
  }

  /** The chosen option and engine of the selected file, with a default for the format. */
  function currentChoice(options: TargetOption[]) {
    const upload = selected();
    if (!upload) return undefined;
    const choice = choices.get(upload.id);
    const option = options.find((o) => o.key === choice?.key);
    if (!option || !choice) return undefined;
    const engine =
      option.engines.find((e) => e.converter === choice.converter) ?? option.engines[0]!;
    return { option, engine };
  }

  function choose(key: string, converter?: string) {
    const upload = selected();
    if (!upload) return;
    const option = optionsFor(upload).find((o) => o.key === key);
    if (!option) return;
    choices.set(upload.id, { key, converter: converter ?? option.engines[0]!.converter });
    // remember the format for the next file of the same type
    localStorage.setItem(`ws-target-${category}`, key);
    renderPicker();
  }

  async function convert() {
    const upload = selected();
    const map = upload && targetMaps.get(upload.id);
    if (!upload || !map) return;
    const chosen = currentChoice(optionsFor(upload));
    if (!chosen) return;
    const ids = applyAll
      ? uploads
          .filter((u) =>
            supports(targetMaps.get(u.id) ?? {}, chosen.engine.converter, chosen.option.key),
          )
          .map((u) => u.id)
      : [upload.id];
    try {
      const { jobId } = await postJson<{ jobId: string }>("/api/uploads/convert", {
        uploads: ids,
        target: chosen.engine.target,
        converter: chosen.engine.converter,
      });
      startedHere.add(jobId);
      for (const id of ids) shownOutput.delete(id);
      follow(await api<Job>(`/api/jobs/${jobId}`));
      if (isPhone()) setView("result");
    } catch (error) {
      toast(`Conversion could not start: ${errorText(error)}`, "error");
    }
  }

  // ---------- jobs ----------

  const isFinished = (job: Job) => ["done", "partial", "failed"].includes(job.status);

  function follow(job: Job) {
    jobs.set(job.id, job);
    renderTree();
    renderResult();
    if (isFinished(job) || streams.has(job.id)) return;
    const source = new EventSource(`/api/jobs/${job.id}/events`);
    streams.set(job.id, source);
    source.onmessage = (event) => {
      const next = JSON.parse(event.data as string) as Job;
      jobs.set(next.id, next);
      if (isFinished(next)) {
        source.close();
        streams.delete(next.id);
        if (startedHere.has(next.id)) {
          const done = next.files.filter((f) => f.status === "done").length;
          if (next.status === "failed")
            toast(next.files[0]?.message ?? next.error ?? "Failed", "error");
          else toast(`${done} ${done === 1 ? "file" : "files"} → ${next.target}`);
        }
      }
      renderTree();
      renderResult();
    };
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) streams.delete(job.id);
    };
  }

  // ---------- selection ----------

  function select(id: string | undefined) {
    selectedId = id;
    if (id) history.replaceState(null, "", `#${id}`);
    const upload = selected();
    if (upload) applySavedChoice(upload);
    renderAll();
  }

  /** Preselects the format last used in this category, once the file's formats are known. */
  function applySavedChoice(upload: Upload) {
    if (choices.has(upload.id) || !targetMaps.has(upload.id)) return;
    const saved = localStorage.getItem(`ws-target-${category}`);
    const option = saved ? optionsFor(upload).find((o) => o.key === saved) : undefined;
    if (option)
      choices.set(upload.id, { key: option.key, converter: option.engines[0]!.converter });
  }

  function showOutput(uploadId: string, ref: OutputRef) {
    shownOutput.set(uploadId, ref);
    if (selectedId !== uploadId) select(uploadId);
    else {
      renderTree();
      renderResult();
    }
    if (isPhone()) setView("result");
  }

  // ---------- rendering ----------

  function renderAll() {
    renderTree();
    renderSource();
    renderPicker();
    renderResult();
  }

  const FILE_ICONS: Record<CategoryId, IconName> = {
    document: "document",
    image: "image",
    audio: "audio",
    video: "video",
    data: "data",
    other: "other",
  };

  function renderTree() {
    filesCount.textContent =
      uploads.length > 0 ? `${uploads.length} ${uploads.length === 1 ? "file" : "files"}` : "Files";
    const rows: Node[] = [];

    if (uploading) {
      rows.push(
        h(
          "li",
          { class: "mb-1 rounded-lg bg-neutral-900 px-3 py-2 text-xs text-neutral-300" },
          h(
            "div",
            { class: "mb-1.5 flex items-center gap-2" },
            spinner("size-3.5 text-accent-400"),
            h("span", { class: "min-w-0 flex-1 truncate" }, uploading.names.join(", ")),
            h("span", { class: "text-neutral-500" }, `${uploading.percent}%`),
          ),
          h(
            "div",
            { class: "h-1 overflow-hidden rounded-full bg-neutral-800" },
            h("div", {
              class: "h-full rounded-full bg-accent-500 transition-[width]",
              attrs: { style: `width: ${uploading.percent}%` },
            }),
          ),
        ),
      );
    }

    for (const upload of uploads) {
      const isSelected = upload.id === selectedId;
      const shown = shownOutput.get(upload.id);
      const outputs = jobsOf(upload.id);
      rows.push(
        h(
          "li",
          { class: "mb-0.5" },
          h(
            "div",
            {
              class: `group flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors ${
                isSelected
                  ? "bg-accent-600/20 text-neutral-50"
                  : "text-neutral-300 hover:bg-neutral-800/60"
              }`,
            },
            h(
              "button",
              {
                class: "flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left",
                attrs: { type: "button", title: upload.name },
                on: { click: () => select(upload.id) },
              },
              h(
                "span",
                { class: isSelected ? "text-accent-300" : "text-neutral-500" },
                icon(FILE_ICONS[category], "size-4"),
              ),
              h("span", { class: "min-w-0 flex-1 truncate" }, upload.name),
              h("span", { class: "shrink-0 text-xs text-neutral-500" }, formatBytes(upload.size)),
            ),
            h(
              "button",
              {
                class:
                  "shrink-0 cursor-pointer rounded p-0.5 text-neutral-500 opacity-0 transition-opacity group-hover:opacity-100 hover:text-red-300 focus:opacity-100",
                attrs: { type: "button", "aria-label": `Remove ${upload.name}`, title: "Remove" },
                on: { click: () => void removeUpload(upload) },
              },
              icon("x", "size-3.5"),
            ),
          ),
          outputs.length > 0 &&
            h(
              "ul",
              { class: "mt-0.5 mb-1 ml-4 border-l border-neutral-800 pl-2" },
              ...outputs.flatMap(({ job, file }) => {
                if (file.status === "pending" || file.status === "running") {
                  return [
                    h(
                      "li",
                      { class: "flex items-center gap-2 px-2 py-1 text-xs text-neutral-400" },
                      spinner("size-3.5 text-accent-400"),
                      `→ ${job.target}`,
                    ),
                  ];
                }
                if (file.status === "failed") {
                  return [
                    h(
                      "li",
                      {},
                      h(
                        "button",
                        {
                          class: `flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-xs text-red-300 hover:bg-neutral-800/60 ${
                            shown?.jobId === job.id ? "bg-neutral-800/60" : ""
                          }`,
                          attrs: { type: "button", title: file.message ?? "Failed" },
                          on: { click: () => showOutput(upload.id, { jobId: job.id, name: "" }) },
                        },
                        icon("alert", "size-3.5 shrink-0"),
                        h("span", { class: "truncate" }, `→ ${job.target} (${job.tool})`),
                      ),
                    ),
                  ];
                }
                return file.outputs.slice(0, 1).map((name) => {
                  const active =
                    isSelected && (shown ? shown.jobId === job.id : outputs[0]?.job.id === job.id);
                  return h(
                    "li",
                    {},
                    h(
                      "button",
                      {
                        class: `flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
                          active
                            ? "bg-neutral-800 text-accent-200"
                            : "text-neutral-400 hover:bg-neutral-800/60 hover:text-neutral-200"
                        }`,
                        attrs: { type: "button", title: name },
                        on: { click: () => showOutput(upload.id, { jobId: job.id, name }) },
                      },
                      h("span", { class: "shrink-0 text-emerald-400" }, icon("check", "size-3.5")),
                      h("span", { class: "min-w-0 flex-1 truncate" }, name),
                      file.outputs.length > 1 &&
                        h("span", { class: "shrink-0 text-neutral-500" }, `${file.outputs.length}`),
                    ),
                  );
                });
              }),
            ),
        ),
      );
    }

    if (rows.length === 0) {
      rows.push(
        h("li", { class: "px-2 py-6 text-center text-xs text-neutral-500" }, "No files yet"),
      );
    }
    tree.replaceChildren(...rows);
  }

  function renderSource() {
    const upload = selected();
    const key = upload?.id ?? "";
    if (key === renderedSource && key) return;
    renderedSource = key;

    if (!upload) {
      sourceHead.replaceChildren(
        h("span", { class: "text-neutral-500" }, getCategory(category).label),
      );
      sourceBody.replaceChildren(
        h(
          "label",
          {
            class:
              "absolute inset-4 flex cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed border-neutral-700 text-center text-neutral-300 transition-colors hover:border-accent-500/70 hover:bg-accent-500/5",
            attrs: { for: "ws-input" },
          },
          h(
            "span",
            {
              class:
                "flex size-14 items-center justify-center rounded-full bg-accent-500/15 text-accent-400",
            },
            icon("upload", "size-7"),
          ),
          "Drop files here or click to choose",
        ),
      );
      return;
    }

    const dims = h("span", { class: "shrink-0 text-xs text-neutral-500" });
    const sourceTools = h("span", { class: "ml-auto flex shrink-0 items-center" });
    sourceHead.replaceChildren(
      h("span", { class: "text-accent-400" }, icon(FILE_ICONS[category])),
      h(
        "span",
        { class: "min-w-0 truncate font-medium text-neutral-100", attrs: { title: upload.name } },
        upload.name,
      ),
      h("span", { class: "shrink-0 text-xs text-neutral-500" }, formatBytes(upload.size)),
      dims,
      sourceTools,
      h(
        "a",
        {
          class: "btn-ghost flex shrink-0 items-center gap-1",
          attrs: {
            href: fileUrl(upload),
            target: "_blank",
            rel: "noopener",
            title: "Open in a new tab",
          },
        },
        icon("external", "size-3.5"),
      ),
    );
    renderPreview(
      sourceBody,
      {
        name: upload.name,
        fileUrl: fileUrl(upload),
        previewUrl: `/api/uploads/${upload.id}/preview`,
      },
      {
        tools: sourceTools,
        pane: "source",
        onInfo: ({ width, height }) => {
          if (width && height) dims.textContent = `${width}×${height}`;
        },
      },
    );
  }

  function chip(option: TargetOption, active: boolean) {
    return h(
      "button",
      {
        class: `cursor-pointer rounded-md border px-2.5 py-1 font-mono text-sm transition-colors ${
          active
            ? "border-accent-500 bg-accent-600 font-semibold text-contrast"
            : "border-neutral-800 bg-neutral-900 text-neutral-200 hover:border-accent-500/60 hover:text-accent-300"
        }`,
        attrs: { type: "button", "aria-pressed": String(active) },
        on: { click: () => choose(option.key) },
      },
      option.label,
    );
  }

  function renderPicker() {
    const upload = selected();
    if (!upload) {
      picker.replaceChildren();
      picker.classList.add("hidden");
      return;
    }
    picker.classList.remove("hidden");
    const map = targetMaps.get(upload.id);
    if (!map) {
      picker.replaceChildren(
        h(
          "div",
          { class: "flex items-center gap-2 p-4 text-sm text-neutral-400" },
          spinner(),
          "Loading formats…",
        ),
      );
      void loadTargets(upload);
      return;
    }
    const options = optionsFor(upload);
    if (options.length === 0) {
      picker.replaceChildren(
        h("p", { class: "p-4 text-sm text-neutral-400" }, "This format is not supported yet."),
      );
      return;
    }
    const split = splitPopular(options, popular);
    // no popular format for this file type: show everything at once
    const others = split.popular.length === 0 ? options : split.others;
    const chosen = currentChoice(options);
    const searching = showOthers || split.popular.length === 0;

    const search = h("input", {
      class: "field w-full px-3 py-1.5 text-sm",
      attrs: {
        type: "search",
        placeholder: "Search formats…",
        value: otherQuery,
        "aria-label": "Search formats",
      },
    });
    const otherList = h("div", { class: "flex flex-wrap gap-1.5" });
    const fillOthers = () => {
      const found = filterTargets(others, otherQuery);
      otherList.replaceChildren(
        ...(found.length > 0
          ? found.map((o) => chip(o, chosen?.option.key === o.key))
          : [h("p", { class: "text-sm text-neutral-500" }, "No match.")]),
      );
    };
    search.addEventListener("input", () => {
      otherQuery = search.value;
      fillOthers();
    });
    fillOthers();

    const supported = chosen
      ? uploads.filter((u) =>
          supports(targetMaps.get(u.id) ?? {}, chosen.engine.converter, chosen.option.key),
        )
      : [];
    // the other files' formats are needed to know which of them can be converted the same way
    for (const u of uploads) if (!targetMaps.has(u.id)) void loadTargets(u);

    picker.replaceChildren(
      h(
        "div",
        {
          class:
            "scrollbar-thin scrollbar-thumb-neutral-700 scrollbar-track-transparent flex max-h-[45vh] flex-col gap-3 overflow-y-auto p-4",
        },
        split.popular.length > 0 &&
          h(
            "div",
            { class: "flex flex-wrap items-center gap-1.5" },
            ...split.popular.map((o) => chip(o, chosen?.option.key === o.key)),
            others.length > 0 &&
              h(
                "button",
                {
                  class: `cursor-pointer rounded-md px-2.5 py-1 text-sm transition-colors ${
                    showOthers ? "text-accent-300" : "text-neutral-400 hover:text-neutral-100"
                  }`,
                  attrs: { type: "button", "aria-expanded": String(showOthers) },
                  on: {
                    click: () => {
                      showOthers = !showOthers;
                      renderPicker();
                    },
                  },
                },
                showOthers ? "Close" : `+${others.length} more`,
              ),
          ),
        searching && h("div", { class: "flex flex-col gap-2" }, search, otherList),
        chosen &&
          h(
            "div",
            { class: "flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" },
            chosen.option.engines.length > 1
              ? h(
                  "label",
                  { class: "flex items-center gap-2 text-neutral-400" },
                  "Engine",
                  engineSelect(chosen.option, chosen.engine.converter),
                )
              : h(
                  "span",
                  { class: "text-neutral-500" },
                  `via ${engineLabel(chosen.engine.converter)}`,
                ),
            uploads.length > 1 &&
              supported.length > 1 &&
              h(
                "label",
                { class: "flex cursor-pointer items-center gap-2 text-neutral-300" },
                h("input", {
                  class: "size-4 accent-accent-500",
                  attrs: { type: "checkbox", ...(applyAll ? { checked: "" } : {}) },
                  on: {
                    change: (e) => {
                      applyAll = (e.target as HTMLInputElement).checked;
                      renderPicker();
                    },
                  },
                }),
                `All files (${supported.length})`,
              ),
          ),
        h(
          "button",
          {
            class:
              "btn-primary py-2.5 disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500 disabled:shadow-none",
            attrs: { type: "button", ...(chosen ? {} : { disabled: "" }) },
            on: { click: () => void convert() },
          },
          chosen
            ? `Convert ${applyAll && supported.length > 1 ? `${supported.length} files ` : ""}to ${chosen.option.label.toUpperCase()}`
            : "Choose a target format",
        ),
      ),
    );
    if (showOthers && document.activeElement === document.body) search.focus();
  }

  function engineSelect(option: TargetOption, current: string) {
    const select = h(
      "select",
      {
        class: "field cursor-pointer px-2 py-1 text-sm",
        on: { change: (e) => choose(option.key, (e.target as HTMLSelectElement).value) },
      },
      ...option.engines.map((e) =>
        h(
          "option",
          { attrs: { value: e.converter, ...(e.converter === current ? { selected: "" } : {}) } },
          engineLabel(e.converter),
        ),
      ),
    );
    return select;
  }

  function renderResult() {
    const upload = selected();
    const empty = () => {
      if (renderedResult === "empty") return;
      renderedResult = "empty";
      resultHead.replaceChildren(h("span", { class: "text-neutral-500" }, "Result"));
      resultBody.replaceChildren(message("convert", "The converted file shows up here"));
    };
    if (!upload) return empty();

    const entries = jobsOf(upload.id);
    const shown = shownOutput.get(upload.id);
    const entry = (shown && entries.find((e) => e.job.id === shown.jobId)) ?? entries[0];

    if (!entry) return empty();

    const { job, file } = entry;
    if (file.status === "pending" || file.status === "running") {
      const key = `running:${upload.id}:${job.id}`;
      if (renderedResult === key) return;
      renderedResult = key;
      resultHead.replaceChildren(
        spinner("size-4 text-accent-400"),
        h("span", { class: "text-neutral-300" }, `Converting to ${job.target}…`),
        h("span", { class: "text-xs text-neutral-500" }, job.tool),
      );
      resultBody.replaceChildren(
        h(
          "div",
          { class: "absolute inset-0 flex flex-col items-center justify-center gap-4" },
          h(
            "div",
            { class: "h-1 w-48 overflow-hidden rounded-full bg-neutral-800" },
            h("div", { class: "indeterminate h-full w-1/3 rounded-full bg-accent-500" }),
          ),
        ),
      );
      return;
    }

    if (file.status === "failed") {
      const key = `failed:${upload.id}:${job.id}`;
      if (renderedResult === key) return;
      renderedResult = key;
      resultHead.replaceChildren(
        h("span", { class: "text-red-300" }, icon("alert")),
        h("span", { class: "text-neutral-300" }, `→ ${job.target}`),
        h("span", { class: "text-xs text-neutral-500" }, job.tool),
      );
      resultBody.replaceChildren(
        message("alert", file.message ?? job.error ?? "Conversion failed", "text-red-300"),
      );
      return;
    }

    const pageKey = `${job.id}:${upload.id}`;
    const page = Math.min(outputPage.get(pageKey) ?? 0, file.outputs.length - 1);
    const name = file.outputs[page]!;
    const key = `done:${upload.id}:${job.id}:${name}`;
    if (renderedResult === key) return;
    renderedResult = key;
    const url = outputUrl({ jobId: job.id, name });
    const sizeEl = h("span", { class: "shrink-0 text-xs text-neutral-500" });
    const dims = h("span", { class: "shrink-0 text-xs text-neutral-500" });
    // one byte is enough to learn the size from Content-Range
    void fetch(url, { headers: { range: "bytes=0-0" } })
      .then((res) => Number(res.headers.get("content-range")?.split("/")[1] ?? 0))
      .then((size) => {
        if (size > 0) {
          // a size change says something about media; a .md → .docx growing 60x does not
          const media = category === "image" || category === "audio" || category === "video";
          sizeEl.textContent = media
            ? `${formatBytes(size)} (${sizeChange(upload.size, size)})`
            : formatBytes(size);
          sizeEl.title = `${formatBytes(upload.size)} → ${formatBytes(size)}`;
        }
      })
      .catch(() => {});

    const pager =
      file.outputs.length > 1 &&
      h(
        "span",
        { class: "flex shrink-0 items-center gap-0.5 text-xs text-neutral-400" },
        h(
          "button",
          {
            class: "cursor-pointer rounded p-0.5 hover:bg-neutral-800 disabled:opacity-30",
            attrs: {
              type: "button",
              "aria-label": "Previous",
              ...(page === 0 ? { disabled: "" } : {}),
            },
            on: {
              click: () => {
                outputPage.set(pageKey, page - 1);
                renderResult();
              },
            },
          },
          icon("left", "size-3.5"),
        ),
        `${page + 1}/${file.outputs.length}`,
        h(
          "button",
          {
            class: "cursor-pointer rounded p-0.5 hover:bg-neutral-800 disabled:opacity-30",
            attrs: {
              type: "button",
              "aria-label": "Next",
              ...(page === file.outputs.length - 1 ? { disabled: "" } : {}),
            },
            on: {
              click: () => {
                outputPage.set(pageKey, page + 1);
                renderResult();
              },
            },
          },
          icon("right", "size-3.5"),
        ),
      );

    const resultTools = h("span", { class: "ml-auto flex shrink-0 items-center" });
    resultHead.replaceChildren(
      h("span", { class: "text-emerald-400" }, icon("check")),
      h(
        "span",
        { class: "min-w-0 truncate font-medium text-neutral-100", attrs: { title: name } },
        name,
      ),
      ...(pager ? [pager] : []),
      sizeEl,
      dims,
      resultTools,
      h(
        "span",
        { class: "flex shrink-0 items-center gap-0.5" },
        h(
          "button",
          {
            class: "btn-ghost flex items-center gap-1",
            attrs: {
              type: "button",
              "data-copy": joinLabel(outputLabel, name),
              title: "Copy path",
            },
          },
          icon("copy", "size-3.5"),
        ),
        h(
          "a",
          {
            class: "btn-ghost flex items-center gap-1",
            attrs: { href: url, target: "_blank", rel: "noopener", title: "Open in a new tab" },
          },
          icon("external", "size-3.5"),
        ),
      ),
    );

    renderPreview(
      resultBody,
      { name, fileUrl: url, previewUrl: `${url}/preview` },
      {
        tools: resultTools,
        pane: "result",
        onInfo: ({ width, height }) => {
          if (width && height) dims.textContent = `${width}×${height}`;
        },
      },
    );
  }

  // ---------- start ----------

  void (async () => {
    try {
      const [list, allJobs] = await Promise.all([
        api<Upload[]>(`/api/uploads?category=${category}`),
        api<Job[]>("/api/jobs"),
      ]);
      uploads = list;
      const ids = new Set(uploads.map((u) => u.id));
      for (const job of allJobs) {
        if (job.kind === "convert" && job.files.some((f) => f.uploadId && ids.has(f.uploadId))) {
          follow(job);
        }
      }
      await Promise.all(uploads.map(loadTargets));
      const fromHash = location.hash.slice(1);
      select(ids.has(fromHash) ? fromHash : uploads.at(-1)?.id);
    } catch (error) {
      toast(`Loading failed: ${errorText(error)}`, "error");
      renderAll();
    }
  })();
}
