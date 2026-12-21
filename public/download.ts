// Download page (src/pages/download.tsx): URL → MP3/MP4 with yt-dlp, yt-dlp version and update.

import type { Job } from "../src/jobs";
import { api, byId, errorText, h, postJson, toast } from "./dom";
import { joinLabel, STAGE_LABELS, STATUS_LABELS } from "./lib";

const STATUS_CLASSES: Record<string, string> = {
  queued: "bg-neutral-800 text-neutral-300",
  running: "bg-accent-500/15 text-accent-300",
  done: "bg-emerald-500/15 text-emerald-300",
  partial: "bg-amber-500/15 text-amber-300",
  failed: "bg-red-500/15 text-red-300",
};

const isFinished = (job: Job) => ["done", "partial", "failed"].includes(job.status);

export function initDownload() {
  const outputLabel =
    document.querySelector<HTMLElement>("#download-form [data-copy]")?.dataset.copy ?? "";

  // ---------- yt-dlp version and update ----------

  const versionEl = byId("ytdlp-version");
  const updateButton = byId<HTMLButtonElement>("ytdlp-update");
  const updateLabel = byId("ytdlp-update-label");
  const channelSelect = byId<HTMLSelectElement>("ytdlp-channel");

  async function loadVersion() {
    try {
      const { version } = await api<{ version: string | null }>("/api/ytdlp/version");
      versionEl.textContent = version ?? "not installed";
    } catch {
      versionEl.textContent = "?";
    }
  }

  updateButton.addEventListener("click", async () => {
    updateButton.disabled = true;
    updateLabel.textContent = "Updating…";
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
        toast(`Update failed: ${result.output || "no details"}`, "error");
      } else if (result.before === result.after) {
        toast(`yt-dlp is up to date (${result.after ?? "?"})`);
      } else {
        toast(`yt-dlp updated: ${result.before ?? "?"} → ${result.after ?? "?"}`);
      }
    } catch (error) {
      toast(`Update failed: ${errorText(error)}`, "error");
    } finally {
      updateButton.disabled = false;
      updateLabel.textContent = "Update";
      void loadVersion();
    }
  });

  void loadVersion();

  // ---------- jobs ----------

  const jobs = new Map<string, Job>();
  const streams = new Map<string, EventSource>();
  const hidden = new Set<string>(JSON.parse(sessionStorage.getItem("hiddenJobs") ?? "[]"));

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
        if (next.status === "done") toast(`Done: ${next.title ?? "download"}`);
        else toast(next.error ?? STATUS_LABELS[next.status] ?? next.status, "error");
      }
    };
    source.onerror = () => {
      // server restarted or the job is gone: stop retrying, keep the last known state
      if (source.readyState === EventSource.CLOSED) streams.delete(job.id);
    };
  }

  function jobCard(job: Job): HTMLElement {
    const time = new Date(job.createdAt).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const heading = job.title ?? job.files[0]?.name ?? "";
    const running = job.status === "running" || job.status === "queued";

    const progress =
      running &&
      h(
        "div",
        { class: "mt-3" },
        h(
          "div",
          { class: "mb-1 flex justify-between text-xs text-neutral-400" },
          h(
            "span",
            {},
            `${STAGE_LABELS[job.stage ?? ""] ?? "Preparing"}${
              job.stage === "downloading" && job.target === "mp4"
                ? " (video and audio separately)"
                : ""
            }`,
          ),
          h("span", {}, job.progress === undefined ? "" : `${job.progress}%`),
        ),
        h(
          "div",
          { class: "h-1.5 overflow-hidden rounded-full bg-neutral-800" },
          h("div", {
            class: `h-full rounded-full bg-linear-to-r from-accent-600 to-accent-400 transition-[width] ${
              job.stage === "processing" ? "animate-pulse" : ""
            }`,
            attrs: {
              style: `width: ${job.stage === "processing" ? 100 : (job.progress ?? 0)}%`,
            },
          }),
        ),
      );

    const files = h(
      "ul",
      { class: "mt-2 flex flex-col gap-1 text-sm" },
      ...job.files.flatMap((file) =>
        file.status === "done"
          ? file.outputs.map((name) =>
              h(
                "li",
                { class: "flex items-center gap-2" },
                h("span", { class: "text-emerald-400" }, "✓"),
                h("span", { class: "min-w-0 flex-1 truncate text-neutral-200" }, name),
                h(
                  "button",
                  {
                    class: "btn-ghost shrink-0",
                    attrs: { type: "button", "data-copy": joinLabel(outputLabel, name) },
                  },
                  "Copy path",
                ),
              ),
            )
          : [],
      ),
    );

    const cancel =
      running &&
      h(
        "button",
        {
          class: "btn-ghost hover:bg-red-500/15 hover:text-red-300",
          attrs: { type: "button" },
          on: {
            click: () => {
              api(`/api/jobs/${job.id}/cancel`, { method: "POST" }).catch((e: unknown) =>
                toast(errorText(e), "error"),
              );
            },
          },
        },
        "Cancel",
      );

    return h(
      "li",
      { class: "rounded-xl border border-neutral-800 bg-neutral-900/70 p-4" },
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
          h("p", { class: "text-xs text-neutral-500" }, `${job.target.toUpperCase()} · ${time}`),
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
      job.status === "failed" &&
        h("p", { class: "mt-2 text-sm break-words text-red-300" }, job.error ?? "Failed"),
    );
  }

  function renderJobs() {
    const visible = [...jobs.values()]
      .filter((job) => job.kind === "download" && !hidden.has(job.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    byId("download-jobs").replaceChildren(...visible.map(jobCard));
    byId("download-jobs-section").classList.toggle("hidden", visible.length === 0);
  }

  byId("clear-jobs").addEventListener("click", () => {
    for (const job of jobs.values()) {
      if (isFinished(job)) hidden.add(job.id);
    }
    sessionStorage.setItem("hiddenJobs", JSON.stringify([...hidden]));
    renderJobs();
  });

  api<Job[]>("/api/jobs")
    .then((list) => list.filter((job) => job.kind === "download").forEach(follow))
    .catch(() => renderJobs());

  // ---------- form ----------

  const form = byId<HTMLFormElement>("download-form");
  const urlInput = byId<HTMLInputElement>("download-url");
  const qualitySelect = byId<HTMLSelectElement>("download-quality");
  const downloadButton = byId<HTMLButtonElement>("download-button");

  const currentFormat = () =>
    form.querySelector<HTMLInputElement>('input[name="format"]:checked')?.value ?? "mp3";

  function syncFormat() {
    qualitySelect.classList.toggle("hidden", currentFormat() !== "mp4");
    localStorage.setItem("format", currentFormat());
  }

  const savedFormat = localStorage.getItem("format");
  const savedQuality = localStorage.getItem("quality");
  if (savedFormat) {
    const radio = form.querySelector<HTMLInputElement>(`input[value="${CSS.escape(savedFormat)}"]`);
    if (radio) radio.checked = true;
  }
  if (savedQuality && Array.from(qualitySelect.options).some((o) => o.value === savedQuality)) {
    qualitySelect.value = savedQuality;
  }
  syncFormat();

  form.addEventListener("change", syncFormat);
  qualitySelect.addEventListener("change", () =>
    localStorage.setItem("quality", qualitySelect.value),
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const format = currentFormat();
    downloadButton.disabled = true;
    try {
      const { jobId } = await postJson<{ jobId: string }>("/api/download", {
        url: urlInput.value,
        format,
        ...(format === "mp4" && { quality: qualitySelect.value }),
      });
      follow(await api<Job>(`/api/jobs/${jobId}`));
      urlInput.value = "";
    } catch (error) {
      toast(`Download could not start: ${errorText(error)}`, "error");
    } finally {
      downloadButton.disabled = false;
      urlInput.focus();
    }
  });
}
