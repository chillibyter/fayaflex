import { randomUUID } from "node:crypto";
import type { Request, Response, NextFunction } from "express";

type Outcome = "acknowledged" | "no_new_data" | "invalid_response" | "failed" | "disconnected";
export function acknowledgedSyncOutcome(status: number, body: unknown): Outcome {
  if (status < 200 || status >= 300) return "failed";
  if (!body || typeof body !== "object") return "invalid_response";
  const { synced, feedPosted } = body as { synced?: unknown; feedPosted?: unknown };
  const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
  if (!count(synced) || (feedPosted !== undefined && !count(feedPosted))) return "invalid_response";
  return synced > 0 || (typeof feedPosted === "number" && feedPosted > 0) ? "acknowledged" : "no_new_data";
}

/** Exactly one terminal record per received HTTP attempt, not per device read.
 * Never log user IDs, body contents, health values, provider errors or tokens.
 */
export function observeSyncAttempt(req: Request, res: Response, next: NextFunction) {
  if (req.method !== "POST") return next();
  const id = randomUUID();
  const started = performance.now();
  const endpoint = (req.originalUrl || req.path).split("?")[0] === "/api/garmin/sync" ? "garmin" : "health_upload";
  res.setHeader("X-Sync-Attempt-Id", id);
  console.info(JSON.stringify({ event: "sync_transport_started", attemptId: id, endpoint }));
  let body: unknown;
  const originalJson = res.json;
  res.json = function (value: unknown) {
    body = value;
    return originalJson.call(this, value);
  };
  let finished = false;
  const terminal = (disconnected: boolean) => {
    if (finished) return;
    finished = true;
    console.info(JSON.stringify({
      event: "sync_transport_finished", attemptId: id, endpoint,
      outcome: disconnected ? "disconnected" : acknowledgedSyncOutcome(res.statusCode, body),
      durationMs: Math.round(performance.now() - started),
    }));
  };
  res.once("finish", () => terminal(false));
  res.once("close", () => terminal(!res.writableFinished));
  next();
}
