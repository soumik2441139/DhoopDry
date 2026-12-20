import { Capacitor } from "@capacitor/core";

export const mapStyleUrl = import.meta.env.VITE_MAP_STYLE_URL?.trim();
export const androidMaps = Capacitor.getPlatform() === "android";
export const androidMapKey = import.meta.env.VITE_ANDROID_LOCATION_API_KEY?.trim();
export const mapAvailable = androidMaps
  ? Boolean(mapStyleUrl && androidMapKey)
  : Boolean(mapStyleUrl) || import.meta.env.DEV;
