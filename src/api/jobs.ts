import { Elysia, t } from "elysia";

import { isFinished, type Job, jobStore, type JobStore } from "../jobs";

const encoder = new TextEncoder();
const sseMessage = (job: Job) => encoder.encode(`data: ${JSON.stringify(job)}\n\n`);

/**
 * Server-sent events with the full job after every change. The first message is the current state,
 * so a page that subscribes late still sees it; the stream ends after the job finishes.
 */
export function jobEventStream(store: JobStore, id: string): Response | undefined {
  const current = store.get(id);
  if (!current) return undefined;

  let unsubscribe = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(sseMessage(current));
      if (isFinished(current)) {
        controller.close();
        return;
      }
      unsubscribe = store.subscribe(id, (job) => {
        controller.enqueue(sseMessage(job));
        if (isFinished(job)) {
          unsubscribe();
          controller.close();
        }
      });
    },
    cancel() {
      unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  });
}

export const jobsApi = new Elysia({ prefix: "/api/jobs" })
  .get("/", () => jobStore.list())
  .get(
    "/:id",
    ({ params, status }) => jobStore.get(params.id) ?? status(404, { error: "Job not found" }),
    { params: t.Object({ id: t.String() }) },
  )
  .get(
    "/:id/events",
    ({ params, status }) =>
      jobEventStream(jobStore, params.id) ?? status(404, { error: "Job not found" }),
    { params: t.Object({ id: t.String() }) },
  );
