import type { Job } from "../src/jobs";
import {
  commonTargets,
  type ConverterOption,
  extensionKey,
  filterOptions,
  formatBytes,
  joinLabel,
  STAGE_LABELS,
  STATUS_LABELS,
  type TargetMap,
} from "./lib";

// ---------- DOM helpers ----------

const byId = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

type Child = Node | string | null | undefined | false;

/** Creates an element. Text always goes in as text nodes, never as HTML. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: {
    class?: string;
    attrs?: Record<string, string>;
    on?: Record<string, EventListener>;
  } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  for (const [k, v] of Object.entries(props.on ?? {})) el.addEventListener(k, v);
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return el;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return body;
}

function toast(message: string, kind: "info" | "error" = "info") {
  const el = h(
    "div",
    {
      class: `pointer-events-auto rounded-md px-4 py-3 text-sm shadow-lg ${
        kind === "error" ? "bg-red-950 text-red-200" : "bg-neutral-800 text-neutral-100"
      }`,
    },
    message,
  );
  byId("toasts").append(el);
  setTimeout(() => el.remove(), kind === "error" ? 8000 : 4000);
}

// ---------- copy buttons ----------

document.addEventListener("click", async (event) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>("[data-copy]");
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy ?? "");
    toast("Path disalin");
  } catch {
    toast("Gagal menyalin", "error");
  }
});

const outputLabel = (panel: "convert" | "download") =>
  document.querySelector<HTMLElement>(`#panel-${panel} [data-copy]`)?.dataset.copy ?? "";

// ---------- tabs ----------

const TABS = ["convert", "download"] as const;
type TabId = (typeof TABS)[number];

function showTab(id: TabId) {
  for (const tab of TABS) {
    byId(`tab-${tab}`).setAttribute("aria-selected", String(tab === id));
    byId(`panel-${tab}`).classList.toggle("hidden", tab !== id);
  }
  localStorage.setItem("tab", id);
  history.replaceState(null, "", `#${id}`);
}

for (const tab of TABS) {
  byId(`tab-${tab}`).addEventListener("click", () => showTab(tab));
}
const savedTab = location.hash.slice(1) || localStorage.getItem("tab");
showTab(TABS.includes(savedTab as TabId) ? (savedTab as TabId) : "convert");
window.addEventListener("hashchange", () => {
  const tab = location.hash.slice(1);
  if (TABS.includes(tab as TabId)) showTab(tab as TabId);
});

// ---------- yt-dlp version and update ----------

const versionEl = byId("ytdlp-version");
const updateButton = byId<HTMLButtonElement>("ytdlp-update");
const channelSelect = byId<HTMLSelectElement>("ytdlp-channel");

async function loadVersion() {
  try {
    const { version } = await api<{ version: string | null }>("/api/ytdlp/version");
    versionEl.textContent = version ?? "tidak terpasang";
  } catch {
    versionEl.textContent = "?";
  }
}

updateButton.addEventListener("click", async () => {
  updateButton.disabled = true;
  updateButton.textContent = "Updating…";
  try {
    const res = await fetch("/api/ytdlp/update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel: channelSelect.value }),
    });
    const result = (await res.json()) as {
      ok: boolean;
      before?: string;
      after?: string;
      output?: string;
    };
    if (!result.ok) {
      toast(`Update gagal: ${result.output || "tanpa keterangan"}`, "error");
    } else if (result.before === result.after) {
      toast(`yt-dlp sudah versi terbaru (${result.after ?? "?"})`);
    } else {
      toast(`yt-dlp diperbarui: ${result.before ?? "?"} → ${result.after ?? "?"}`);
    }
  } catch (error) {
    toast(`Update gagal: ${String(error)}`, "error");
  } finally {
    updateButton.disabled = false;
    updateButton.textContent = "Update";
    void loadVersion();
  }
});

void loadVersion();

// ---------- jobs ----------

const jobs = new Map<string, Job>();
const streams = new Map<string, EventSource>();
const hidden = new Set<string>(JSON.parse(sessionStorage.getItem("hiddenJobs") ?? "[]"));

const isFinished = (job: Job) => ["done", "partial", "failed"].includes(job.status);

function follow(job: Job) {
  jobs.set(job.id, job);
  renderJobs();
  if (isFinished(job) || streams.has(job.id)) return;
  const source = new EventSource(`/api/jobs/${job.id}/events`);
  streams.set(job.id, source);
  source.onmessage = (event) => {
    const next = JSON.parse(event.data as string) as Job;
    jobs.set(next.id, next);
    renderJobs();
    if (isFinished(next)) {
      // the server ends the stream; close so EventSource does not reconnect
      source.close();
      streams.delete(next.id);
      notifyFinished(next);
    }
  };
  source.onerror = () => {
    // server restarted or the job is gone: stop retrying, keep the last known state
    if (source.readyState === EventSource.CLOSED) streams.delete(job.id);
  };
}

function notifyFinished(job: Job) {
  if (job.status === "done") {
    const count = job.files.reduce((n, f) => n + f.outputs.length, 0);
    toast(
      job.kind === "download" ? `Selesai: ${job.title ?? "download"}` : `${count} file selesai`,
    );
  } else {
    toast(job.error ?? `${STATUS_LABELS[job.status]}`, "error");
  }
}

const STATUS_CLASSES: Record<string, string> = {
  queued: "bg-neutral-800 text-neutral-300",
  running: "bg-sky-950 text-sky-300",
  done: "bg-accent-500/15 text-accent-400",
  partial: "bg-amber-950 text-amber-300",
  failed: "bg-red-950 text-red-300",
};

function jobCard(job: Job): HTMLElement {
  const label = outputLabel(job.kind === "download" ? "download" : "convert");
  const time = new Date(job.createdAt).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const heading =
    job.kind === "download"
      ? (job.title ?? job.files[0]?.name ?? "")
      : job.files.length === 1
        ? (job.files[0]?.name ?? "")
        : `${job.files.length} file`;

  const meta =
    job.kind === "download"
      ? `${job.target.toUpperCase()} · ${time}`
      : `→ ${job.target} · ${job.tool} · ${time}`;

  const running = job.status === "running" || job.status === "queued";

  const progress =
    job.kind === "download" && running
      ? h(
          "div",
          { class: "mt-3" },
          h(
            "div",
            { class: "mb-1 flex justify-between text-xs text-neutral-400" },
            h(
              "span",
              {},
              `${STAGE_LABELS[job.stage ?? ""] ?? "Menyiapkan"}${
                job.stage === "downloading" && job.target === "mp4"
                  ? " (video & audio terpisah)"
                  : ""
              }`,
            ),
            h("span", {}, job.progress === undefined ? "" : `${job.progress}%`),
          ),
          h(
            "div",
            { class: "h-1.5 overflow-hidden rounded-full bg-neutral-800" },
            h("div", {
              class: `h-full rounded-full bg-accent-500 transition-[width] ${
                job.stage === "processing" ? "animate-pulse" : ""
              }`,
              attrs: {
                style: `width: ${job.stage === "processing" ? 100 : (job.progress ?? 0)}%`,
              },
            }),
          ),
        )
      : null;

  const files = h(
    "ul",
    { class: "mt-2 flex flex-col gap-1 text-sm" },
    ...job.files.flatMap((file) => {
      if (file.status === "done") {
        return file.outputs.map((name) =>
          h(
            "li",
            { class: "flex items-center gap-2" },
            h("span", { class: "text-accent-500" }, "✓"),
            h("span", { class: "min-w-0 flex-1 truncate text-neutral-200" }, name),
            h(
              "button",
              {
                class: "shrink-0 cursor-pointer text-xs text-neutral-500 hover:text-neutral-300",
                attrs: { type: "button", "data-copy": joinLabel(label, name) },
              },
              "Salin path",
            ),
          ),
        );
      }
      if (file.status === "failed" && job.kind === "convert") {
        return [
          h(
            "li",
            { class: "flex gap-2 text-red-300" },
            h("span", {}, "✗"),
            h("span", { class: "truncate" }, `${file.name}: ${file.message ?? "gagal"}`),
          ),
        ];
      }
      if (job.kind === "convert" && running) {
        return [h("li", { class: "truncate text-neutral-500" }, `… ${file.name}`)];
      }
      return [];
    }),
  );

  const error =
    job.kind === "download" && job.status === "failed"
      ? h("p", { class: "mt-2 text-sm break-words text-red-300" }, job.error ?? "Gagal")
      : null;

  const cancel =
    job.kind === "download" && running
      ? h(
          "button",
          {
            class: "cursor-pointer text-xs text-neutral-400 hover:text-red-300",
            attrs: { type: "button" },
            on: {
              click: () => {
                api(`/api/jobs/${job.id}/cancel`, { method: "POST" }).catch((e: unknown) =>
                  toast(String(e), "error"),
                );
              },
            },
          },
          "Batalkan",
        )
      : null;

  return h(
    "li",
    { class: "rounded-lg border border-neutral-800 bg-neutral-950/40 p-4" },
    h(
      "div",
      { class: "flex items-start justify-between gap-3" },
      h(
        "div",
        { class: "min-w-0" },
        h(
          "p",
          { class: "truncate font-medium text-neutral-100", attrs: { title: heading } },
          heading,
        ),
        h("p", { class: "text-xs text-neutral-500" }, meta),
      ),
      h(
        "div",
        { class: "flex shrink-0 items-center gap-3" },
        cancel,
        h(
          "span",
          { class: `rounded-full px-2 py-0.5 text-xs ${STATUS_CLASSES[job.status] ?? ""}` },
          STATUS_LABELS[job.status] ?? job.status,
        ),
      ),
    ),
    progress,
    files,
    error,
  );
}

function renderJobs() {
  for (const kind of ["convert", "download"] as const) {
    const list = byId(`${kind}-jobs`);
    const visible = [...jobs.values()]
      .filter((job) => job.kind === kind && !hidden.has(job.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    list.replaceChildren(...visible.map(jobCard));
    byId(`${kind}-jobs-empty`).classList.toggle("hidden", visible.length > 0);
  }
}

for (const button of Array.from(document.querySelectorAll<HTMLElement>("[data-clear-jobs]"))) {
  button.addEventListener("click", () => {
    for (const job of jobs.values()) {
      if (isFinished(job) && `${job.kind}-jobs` === button.dataset.clearJobs) hidden.add(job.id);
    }
    sessionStorage.setItem("hiddenJobs", JSON.stringify([...hidden]));
    renderJobs();
  });
}

api<Job[]>("/api/jobs")
  .then((list) => list.forEach(follow))
  .catch(() => renderJobs());

// ---------- convert ----------

let files: File[] = [];
let options: ConverterOption[] = [];
let selected: { converter: string; target: string } | undefined;
const targetCache = new Map<string, Promise<TargetMap>>();

const fileInput = byId<HTMLInputElement>("file-input");
const dropzone = byId("dropzone");
const fileList = byId("file-list");
const targetSection = byId("target-section");
const targetList = byId("target-list");
const targetSearch = byId<HTMLInputElement>("target-search");
const convertButton = byId<HTMLButtonElement>("convert-button");

function targetsFor(file: File): Promise<TargetMap> {
  const key = extensionKey(file.name);
  let cached = targetCache.get(key);
  if (!cached) {
    cached = key
      ? api<TargetMap>(`/api/targets?file=${encodeURIComponent(file.name)}`)
      : Promise.resolve({});
    targetCache.set(key, cached);
  }
  return cached;
}

async function setFiles(next: File[]) {
  files = next;
  renderFiles();
  if (files.length === 0) {
    options = [];
  } else {
    try {
      options = commonTargets(await Promise.all(files.map(targetsFor)));
    } catch (error) {
      toast(`Gagal memuat format: ${String(error)}`, "error");
      options = [];
    }
  }
  if (
    selected &&
    !options.some((o) => o.converter === selected?.converter && o.targets.includes(selected.target))
  ) {
    selected = undefined;
  }
  renderTargets();
  updateConvertButton();
}

function renderFiles() {
  fileList.replaceChildren(
    ...files.map((file, index) =>
      h(
        "li",
        { class: "flex items-center gap-3 rounded-md bg-neutral-950/40 px-3 py-2 text-sm" },
        h("span", { class: "min-w-0 flex-1 truncate text-neutral-200" }, file.name),
        h("span", { class: "shrink-0 text-neutral-500" }, formatBytes(file.size)),
        h(
          "button",
          {
            class: "shrink-0 cursor-pointer px-1 text-neutral-500 hover:text-red-300",
            attrs: { type: "button", "aria-label": `Hapus ${file.name}` },
            on: { click: () => void setFiles(files.filter((_, i) => i !== index)) },
          },
          "✕",
        ),
      ),
    ),
  );
}

function renderTargets() {
  targetSection.classList.toggle("hidden", files.length === 0);
  const shown = filterOptions(options, targetSearch.value);
  if (files.length > 0 && options.length === 0) {
    targetList.replaceChildren(
      h(
        "p",
        { class: "text-sm text-neutral-400" },
        files.length > 1
          ? "Tidak ada format tujuan yang bisa dipakai untuk semua file ini. Coba pisahkan file yang berbeda jenis."
          : "Jenis file ini belum didukung.",
      ),
    );
    return;
  }
  if (shown.length === 0) {
    targetList.replaceChildren(h("p", { class: "text-sm text-neutral-400" }, "Tidak ditemukan."));
    return;
  }
  targetList.replaceChildren(
    ...shown.map(({ converter, targets }) =>
      h(
        "div",
        {},
        h("p", { class: "mb-1.5 text-xs font-medium text-neutral-500" }, converter),
        h(
          "div",
          { class: "flex flex-wrap gap-1.5" },
          ...targets.map((target) => {
            const isSelected = selected?.converter === converter && selected.target === target;
            return h(
              "button",
              {
                class: `cursor-pointer rounded-md px-2.5 py-1 text-sm transition-colors ${
                  isSelected
                    ? "bg-accent-500 font-semibold text-contrast"
                    : "bg-neutral-800 text-neutral-200 hover:bg-neutral-700"
                }`,
                attrs: { type: "button", "aria-pressed": String(isSelected) },
                on: {
                  click: () => {
                    selected = { converter, target };
                    renderTargets();
                    updateConvertButton();
                  },
                },
              },
              target,
            );
          }),
        ),
      ),
    ),
  );
}

function updateConvertButton() {
  convertButton.disabled = files.length === 0 || !selected;
  convertButton.textContent =
    files.length === 0
      ? "Pilih file dulu"
      : !selected
        ? "Pilih format tujuan"
        : `Konversi ${files.length} file ke ${selected.target} (${selected.converter})`;
}

fileInput.addEventListener("change", () => {
  void setFiles([...files, ...Array.from(fileInput.files ?? [])]);
  fileInput.value = "";
});

for (const type of ["dragenter", "dragover"]) {
  dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.dataset.over = "true";
  });
}
for (const type of ["dragleave", "drop"]) {
  dropzone.addEventListener(type, () => {
    dropzone.dataset.over = "false";
  });
}
dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  const dropped = event.dataTransfer?.files;
  if (dropped?.length) void setFiles([...files, ...Array.from(dropped)]);
});

targetSearch.addEventListener("input", renderTargets);

convertButton.addEventListener("click", async () => {
  if (!selected || files.length === 0) return;
  const form = new FormData();
  for (const file of files) form.append("files", file);
  form.append("target", selected.target);
  form.append("converter", selected.converter);

  convertButton.disabled = true;
  convertButton.textContent = "Mengunggah…";
  try {
    const { jobId } = await api<{ jobId: string }>("/api/convert", { method: "POST", body: form });
    follow(await api<Job>(`/api/jobs/${jobId}`));
    targetSearch.value = "";
    await setFiles([]);
  } catch (error) {
    toast(
      `Konversi gagal dimulai: ${error instanceof Error ? error.message : String(error)}`,
      "error",
    );
    updateConvertButton();
  }
});

// ---------- download ----------

const downloadForm = byId<HTMLFormElement>("download-form");
const urlInput = byId<HTMLInputElement>("download-url");
const qualitySelect = byId<HTMLSelectElement>("download-quality");
const downloadButton = byId<HTMLButtonElement>("download-button");

const currentFormat = () =>
  downloadForm.querySelector<HTMLInputElement>('input[name="format"]:checked')?.value ?? "mp3";

function syncFormat() {
  qualitySelect.classList.toggle("hidden", currentFormat() !== "mp4");
  localStorage.setItem("format", currentFormat());
}

const savedFormat = localStorage.getItem("format");
const savedQuality = localStorage.getItem("quality");
if (savedFormat) {
  const radio = downloadForm.querySelector<HTMLInputElement>(
    `input[value="${CSS.escape(savedFormat)}"]`,
  );
  if (radio) radio.checked = true;
}
if (savedQuality && Array.from(qualitySelect.options).some((o) => o.value === savedQuality)) {
  qualitySelect.value = savedQuality;
}
syncFormat();

downloadForm.addEventListener("change", syncFormat);
qualitySelect.addEventListener("change", () =>
  localStorage.setItem("quality", qualitySelect.value),
);

downloadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const format = currentFormat();
  downloadButton.disabled = true;
  try {
    const { jobId } = await api<{ jobId: string }>("/api/download", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: urlInput.value,
        format,
        ...(format === "mp4" && { quality: qualitySelect.value }),
      }),
    });
    follow(await api<Job>(`/api/jobs/${jobId}`));
    urlInput.value = "";
  } catch (error) {
    toast(
      `Download gagal dimulai: ${error instanceof Error ? error.message : String(error)}`,
      "error",
    );
  } finally {
    downloadButton.disabled = false;
    urlInput.focus();
  }
});
