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
    return {
      sounds: Capacitor.isNativePlatform() ? saved?.sounds !== false : saved?.sounds === true,
      haptics: saved?.haptics === true,
    };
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
let context: AudioContext | undefined;

async function webSound(event: FeedbackEvent) {
  if (!navigator.userActivation?.isActive && !context) return;
  if (typeof AudioContext === "undefined") return;
  context ??= new AudioContext();
  if (context.state === "suspended") {
    if (!navigator.userActivation?.isActive) return;
    await context.resume();
  }
  if (context.state !== "running" || !feedbackPreferences().sounds) return;
  const start = context.currentTime;
  const note = context.createOscillator();
  const volume = context.createGain();
  note.frequency.value = event === "error" ? 260 : confirms.has(event) ? 660 : 440;
  volume.gain.setValueAtTime(0.001, start);
  volume.gain.exponentialRampToValueAtTime(0.045, start + 0.008);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.085);
  note.connect(volume);
  volume.connect(context.destination);
  note.start(start);
  note.stop(start + 0.09);
  note.onended = () => {
    note.disconnect();
    volume.disconnect();
  };
}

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
  } else {
    if (preferences.sounds) void webSound(event).catch(() => {});
    if (preferences.haptics && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      navigator.vibrate?.(confirms.has(event) ? 25 : 12);
    }
  }
}

const nativeSounds = registerPlugin<{ tap(): Promise<void> }>("DhoopDryFeedback");
