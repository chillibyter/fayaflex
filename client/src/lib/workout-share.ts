export const APP_STORE_URL = "https://apps.apple.com/us/app/fayaflex/id6757204288";
export const GOOGLE_PLAY_URL = "https://play.google.com/store/apps/details?id=com.FayaFlex.App";
// One link for every phone: the server sends iPhones to the App Store and
// Android phones to Google Play, and shows both on other devices.
export const APP_DOWNLOAD_URL = "https://fayaflex.com/download";

// Put the link in the text; a separate Web Share `url` would repeat it.
export function workoutShareText(summary: string) {
  return `${summary.trim() || "Just crushed a workout on FayaFlex!"}\n\nJoin me on FayaFlex. Get the app: ${APP_DOWNLOAD_URL}`;
}
