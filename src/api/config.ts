import { Elysia } from "elysia";

import { CONVERT_OUTPUT_LABEL, DOWNLOAD_OUTPUT_LABEL } from "../helpers/env";

/** What the UI needs to know about this installation. */
export const configApi = new Elysia().get("/api/config", () => ({
  convertOutput: CONVERT_OUTPUT_LABEL,
  downloadOutput: DOWNLOAD_OUTPUT_LABEL,
}));
