/** Map server errors to actionable copy without exposing raw server output. */
export function postFailureMessage(error: unknown, context: "post" | "upload" | "announcement") {
  const text = error instanceof Error ? error.message : "";
  const status = Number(/^(\d{3}):/.exec(text)?.[1] ?? 0);
  if (status === 401) return "Your session has expired. Sign in again before posting. Your draft has been kept.";
  if (status === 403) return context === "announcement"
    ? "This announcement must be posted by the platform owner on the FayaFlex website, not inside the mobile app."
    : "You don't have permission to post. Sign in again with your account. Your draft has been kept.";
  if (status === 413) return context === "upload"
    ? "This photo is too large. Choose an image smaller than 20 MB."
    : "This post is too large. Try a smaller photo or shorter caption. Your draft has been kept.";
  if (status === 400 || status === 415 || status === 422) return context === "upload"
    ? "This image could not be processed. Try a JPG, PNG, or WebP image under 20 MB."
    : context === "announcement"
      ? "The announcement confirmation was rejected. Refresh its status, then review and confirm again."
      : "The post was rejected. Use a caption of up to 2,000 characters or attach a photo. Your draft has been kept.";
  if (context === "upload") return "Your photo could not be uploaded. Check your connection and try again. Your draft has been kept; no post was submitted.";
  if (context === "announcement") return "We couldn't confirm whether the announcement was posted. Refresh announcement status before retrying; a saved post will not be duplicated.";
  return "We couldn't confirm whether your post was saved. Your draft has been kept. Refresh the timeline and check for it before posting again to avoid a duplicate.";
}