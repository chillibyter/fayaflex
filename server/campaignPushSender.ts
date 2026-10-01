import type { PushPayload } from "./pushService";

export type NativeCampaignToken = { id: string; token: string; platform: string; webSubscription: unknown };
export type NativePushOutcome = "accepted" | "rejected" | "uncertain";
export type NativePushResult = { deviceId: string; outcome: NativePushOutcome };
export interface NativeCampaignTransport {
  ready(token: NativeCampaignToken): boolean;
  submit(token: NativeCampaignToken, payload: PushPayload): Promise<NativePushOutcome>;
}

// No retries or alternative-gateway fallback after a possibly accepted attempt.
// A timeout is ambiguous, not evidence that the provider failed to accept it.
export async function submitNativeCampaign(
  tokens: NativeCampaignToken[], payload: PushPayload, transport: NativeCampaignTransport, timeoutMs = 30_000,
): Promise<NativePushResult[]> {
  return Promise.all(tokens.map(async token => {
    if (!["ios", "android"].includes(token.platform) || !transport.ready(token))
      return { deviceId: token.id, outcome: "rejected" as const };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const outcome = await Promise.race([
        transport.submit(token, payload),
        new Promise<NativePushOutcome>(resolve => {
          timer = setTimeout(() => resolve("uncertain"), timeoutMs);
        }),
      ]);
      return { deviceId: token.id, outcome };
    } catch {
      return { deviceId: token.id, outcome: "uncertain" as const };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }));
}

export function fcmHttpOutcome(status: number, body: unknown): NativePushOutcome {
  if (status === 200 && body && typeof body === "object" && "name" in body &&
      typeof body.name === "string" && body.name.startsWith("projects/")) return "accepted";
  // Authoritative validation/auth/token/quota rejection. A 5xx or malformed
  // response might follow provider-side acceptance and remains ambiguous.
  return [400, 401, 403, 404, 429].includes(status) ? "rejected" : "uncertain";
}

export async function submitFcmCampaignOnce(
  projectId: string, token: NativeCampaignToken, payload: PushPayload,
  credential: { getAccessToken(): Promise<{ access_token: string }> },
  request: typeof fetch = fetch,
): Promise<NativePushOutcome> {
  const signal = AbortSignal.timeout(25_000);
  const { access_token } = await credential.getAccessToken();
  signal.throwIfAborted();
  const response = await request(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
    {
      method: "POST", redirect: "error", signal,
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: {
        token: token.token,
        notification: { title: payload.title, body: payload.body },
        data: { url: payload.url || "/", type: payload.type, ...(payload.data || {}) },
        android: { priority: "HIGH", notification: { sound: "default", channel_id: "fayaflex-default" } },
        apns: { payload: { aps: { sound: "default", badge: 1 } } },
      } }),
    },
  );
  const body: unknown = await response.json().catch(() => null);
  return fcmHttpOutcome(response.status, body);
}