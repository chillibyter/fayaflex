import type { Request, Response, NextFunction } from "express";
import { ChallengeError } from "./globalChallengeLogic";
import type { PrizeReminderService } from "./prizeReminderCampaign";

export function validReminderSendOrigin(req: Pick<Request, "get" | "protocol">) {
  const origin = req.get("Origin");
  if (!origin) return false; // This owner operation requires an explicit same-origin website request.
  try {
    const parsed = new URL(origin);
    // This admin operation is website-only. A syntactically plausible Bearer
    // header is NOT authentication: session middleware may prefer a cookie.
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.origin !== origin ||
        parsed.hostname === "localhost" || parsed.hostname.endsWith(".localhost") ||
        parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]") return false;
    const sameOrigin = `${req.protocol}://${req.get("Host")}`;
    return origin === sameOrigin;
  } catch { return false; }
}

export function prizeReminderHandler(service: Pick<PrizeReminderService, "preview" | "send">, send = false) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.set("Cache-Control", "no-store");
    try {
      // Existing session cookies use SameSite=None for the Replit webview.
      // Exact origin + JSON protects this consequential owner action from form
      // CSRF and the application's legacy broad CORS substring allowlist.
      if (send && !req.is("application/json")) throw new ChallengeError(415, "Send confirmation must be application/json");
      if (send && !validReminderSendOrigin(req)) throw new ChallengeError(403, "Request origin is not authorized for prize reminder sends");
      res.json(send ? await service.send(req.user?.id, req.body?.confirmation) : await service.preview(req.user?.id));
    } catch (error) {
      if (error instanceof ChallengeError) { res.status(error.status).json({ message: error.message }); return; }
      next(error);
    }
  };
}