export const APP_STORE_URL = "https://apps.apple.com/us/app/fayaflex/id6757204288";
export const GOOGLE_PLAY_URL = "https://play.google.com/store/apps/details?id=com.FayaFlex.App";

// Put both links in the text; a separate Web Share `url` would repeat one.
export function workoutShareText(summary: string) {
  return `${summary.trim() || "Just crushed a workout on FayaFlex!"}\n\nJoin me on FayaFlex:\niPhone: ${APP_STORE_URL}\nAndroid: ${GOOGLE_PLAY_URL}`;
}
