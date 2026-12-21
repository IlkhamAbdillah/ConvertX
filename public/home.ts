// Home page (src/pages/root.tsx): pick a category, or drop files and go to their category.

import { CATEGORIES } from "../src/categories";
import { api, byId, errorText, onPageDrop, toast, type Upload, uploadFiles } from "./dom";

export function initHome() {
  // old links to the single-page UI
  if (location.hash === "#download") location.replace("/download");

  const drop = byId("home-drop");
  const input = byId<HTMLInputElement>("home-input");
  const label = byId("home-drop-label");
  const idleText = label.textContent ?? "";

  function showCounts(uploads: Upload[]) {
    for (const category of CATEGORIES) {
      const count = uploads.filter((u) => u.category === category.id).length;
      const badge = byId(`count-${category.id}`);
      badge.textContent = String(count);
      badge.classList.toggle("hidden", count === 0);
    }
  }

  async function add(files: File[]) {
    if (files.length === 0) return;
    try {
      const added = await uploadFiles(files, (percent) => {
        label.textContent = `Mengunggah… ${percent}%`;
      });
      const first = added[0];
      if (first) location.href = `/convert/${first.category}#${first.id}`;
    } catch (error) {
      label.textContent = idleText;
      toast(`Gagal mengunggah: ${errorText(error)}`, "error");
    }
  }

  input.addEventListener("change", () => void add(Array.from(input.files ?? [])));
  onPageDrop(
    (files) => void add(files),
    (over) => {
      drop.dataset.over = String(over);
    },
  );

  api<Upload[]>("/api/uploads")
    .then(showCounts)
    .catch(() => {});
}
