import { Elysia } from "elysia";

import { BaseHtml } from "../components/base";
import { CONVERT_OUTPUT_DIR, DOWNLOAD_OUTPUT_DIR } from "../helpers/env";

// Placeholder until the new UI (plan.md, Tahap 4) replaces it.
export const root = new Elysia().get("/", () => (
  <BaseHtml>
    <>
      <main class="mx-auto w-full max-w-2xl flex-1 p-8">
        <h1 class="mb-4 text-2xl font-bold">ConvertX Personal</h1>
        <p class="mb-2 text-neutral-400">UI baru sedang dibuat.</p>
        <ul class="text-sm text-neutral-400">
          <li>
            Convert → <code safe>{CONVERT_OUTPUT_DIR}</code>
          </li>
          <li>
            Download → <code safe>{DOWNLOAD_OUTPUT_DIR}</code>
          </li>
        </ul>
      </main>
      <script src="/app.js" defer />
    </>
  </BaseHtml>
));
