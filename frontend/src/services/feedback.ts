import { Capacitor, registerPlugin } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

export type FeedbackEvent = "tap" | "navigation" | "selection" | "toggle" | "pin" | "gps"
  | "scan-target" | "scan-stable" | "capture" | "horizon-saved" | "analysis" | "advisor"
  | "success" | "warning" | "error";
type Preferences = { sounds: boolean; haptics: boolean };
const key = "dhoopdry-feedback";

export function feedbackPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
    return { sounds: saved?.sounds !== false, haptics: saved?.haptics === true };
  } catch {
    return { sounds: false, haptics: false };
  }
}

export function saveFeedbackPreferences(value: Preferences) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Some WebViews block local storage.
  }
}

const confirms = new Set<FeedbackEvent>(["gps", "horizon-saved", "analysis", "advisor", "success"]);
let lastFeedback = -Infinity;

export function playFeedback(event: FeedbackEvent) {
  if (document.hidden || !navigator.userActivation?.hasBeenActive) return;
  const now = performance.now();
  if (now - lastFeedback < (event === "scan-target" || event === "scan-stable" ? 1000 : 120)) return;
  const preferences = feedbackPreferences();
  if (!preferences.haptics && !preferences.sounds) return;
  lastFeedback = now;
  if (Capacitor.isNativePlatform()) {
    if (preferences.sounds) void nativeSounds.tap().catch(() => {});
    if (preferences.haptics) {
      const type = event === "error" ? NotificationType.Error : event === "warning" ? NotificationType.Warning
        : confirms.has(event) ? NotificationType.Success : undefined;
      void (type ? Haptics.notification({ type }) : Haptics.impact({ style: ImpactStyle.Light })).catch(() => {});
    }
  }
}

const nativeSounds = registerPlugin<{ tap(): Promise<void> }>("DhoopDryFeedback");
