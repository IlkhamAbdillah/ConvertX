import { Elysia } from "elysia";

export const healthcheck = new Elysia().get("/healthcheck", () => {
  return { status: "ok" };
});
