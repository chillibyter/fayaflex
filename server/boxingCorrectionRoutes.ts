import type { Express } from "express";
import { isAuthenticated } from "./auth";
import { boxingCorrection } from "./boxingCorrection";
import { ChallengeError } from "./globalChallengeLogic";

export function registerBoxingCorrectionRoutes(app: Express) {
  const path = "/api/activity-corrections/boxing-199";
  for (const method of ["get", "post"] as const) app[method](path, isAuthenticated, async (req: any, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (method === "post" && !req.is("application/json")) {
        return res.status(415).json({ message: "Confirmation must be JSON." });
      }
      // Auth middleware verifies session/JWT; native clients are supported.
      res.json(await boxingCorrection(req.user.id, method === "post" ? (req.body ?? {}) : undefined));
    } catch (error) {
      if (error instanceof ChallengeError) return res.status(error.status).json({ message: error.message });
      console.error("[BoxingCorrection] Request failed", error);
      res.status(500).json({ message: "Correction could not be confirmed. Refresh its status before retrying." });
    }
  });
}