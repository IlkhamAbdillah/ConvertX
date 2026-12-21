// Entry of the client bundle: runs the script of the current page (data-page on <body>).

import { initCopyButtons } from "./dom";
import { initDownload } from "./download";
import { initHome } from "./home";
import { initWorkspace } from "./workspace";

initCopyButtons();

const PAGES: Record<string, () => void> = {
  home: initHome,
  workspace: initWorkspace,
  download: initDownload,
};

PAGES[document.body.dataset.page ?? ""]?.();
