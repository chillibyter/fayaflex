import type { Request, Response } from "express";

export const APPLE_STORE = "https://apps.apple.com/us/app/fayaflex/id6757204288";
export const ANDROID_STORE = "https://play.google.com/store/apps/details?id=com.FayaFlex.App";

export function storeForDevice(userAgent: string): string | null {
  if (/android/i.test(userAgent)) return ANDROID_STORE;
  if (/iPhone|iPad|iPod/i.test(userAgent)) return APPLE_STORE;
  return null;
}

export function appDownload(req: Request, res: Response) {
  // Never let a shared cache send an iPhone visitor to the Android store.
  res.set("Cache-Control", "no-store");
  res.vary("User-Agent");
  const store = storeForDevice(req.get("user-agent") || "");
  if (store) return res.redirect(302, store);
  return res.type("html").send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Download FayaFlex</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f5faf6;color:#16382a}
main{max-width:32rem;margin:12vh auto;padding:24px}h1{font-size:2rem}
a{display:block;padding:18px;margin:16px 0;background:#176e3c;color:white;border-radius:12px;font-weight:600;text-decoration:none}
a:focus-visible{outline:3px solid #16382a;outline-offset:4px}
</style></head><body><main><h1>Download FayaFlex</h1>
<p>Move more. Compete together. Choose your app store to get started.</p>
<a href="${APPLE_STORE}">Download on the App Store — iPhone and iPad</a>
<a href="${ANDROID_STORE}">Get it on Google Play — Android</a>
<p>If you are using a computer, open this page on your phone or scan the FayaFlex QR code.</p>
</main><script>
// iPadOS may identify itself as a Mac when requesting desktop websites.
if (/Macintosh|MacIntel/.test(navigator.userAgent + navigator.platform) && navigator.maxTouchPoints > 1) {
  window.location.replace(${JSON.stringify(APPLE_STORE)});
}
</script></body></html>`);
}
