import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Point } from "./api";

export type LocationFix = Point & {
  accuracyMeters: number;
  acquiredAt: number;
  source: "android-precise-permission" | "android-approximate-permission" | "browser";
};

type LocationIssue = "permission_denied" | "services_disabled" | "timeout" | "unavailable";
const messages: Record<LocationIssue, string> = {
  permission_denied: "Location permission was denied. Choose a city, enter coordinates, or allow access in settings.",
  services_disabled: "Turn on Location in Android settings, or enter coordinates.",
  timeout: "Location fix timed out. Try again with a clear view of the sky, or enter coordinates.",
  unavailable: "Location is unavailable. Choose a city or enter coordinates.",
};

export class LocationError extends Error {
  readonly issue: LocationIssue;

  constructor(issue: LocationIssue) {
    super(messages[issue]);
    this.issue = issue;
  }
}

export async function locateCurrent(): Promise<LocationFix> {
  try {
    if (Capacitor.getPlatform() === "android") {
      let permissions = await Geolocation.checkPermissions();
      if (permissions.coarseLocation !== "granted" &&
          ["prompt", "prompt-with-rationale"].includes(permissions.coarseLocation)) {
        permissions = await Geolocation.requestPermissions({ permissions: ["location", "coarseLocation"] });
      }
      const precise = permissions.location === "granted";
      if (!precise && permissions.coarseLocation !== "granted") {
        throw new LocationError("permission_denied");
      }
      const fix = await Geolocation.getCurrentPosition({ enableHighAccuracy: precise, timeout: 20000, maximumAge: 0 });
      return {
        latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyMeters: fix.coords.accuracy,
        acquiredAt: fix.timestamp, source: precise ? "android-precise-permission" : "android-approximate-permission",
      };
    }
    if (!navigator.geolocation) throw new LocationError("unavailable");
    const fix = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
    return {
      latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyMeters: fix.coords.accuracy,
      acquiredAt: fix.timestamp, source: "browser",
    };
  } catch (error) {
    if (error instanceof LocationError) throw error;
    const code = (error as { code?: unknown })?.code;
    if (code === 1 || code === "OS-PLUG-GLOC-0003") throw new LocationError("permission_denied");
    if (["OS-PLUG-GLOC-0007", "OS-PLUG-GLOC-0009", "OS-PLUG-GLOC-0017"].includes(String(code))) {
      throw new LocationError("services_disabled");
    }
    if (code === 3 || code === "OS-PLUG-GLOC-0010") throw new LocationError("timeout");
    throw new LocationError("unavailable");
  }
}

export function useLocationFix() {
  const [state, setState] = useState<{ pending: boolean; fix?: LocationFix; error?: LocationError }>({ pending: false });
  const attempt = useRef(0);
  const locate = useCallback(async () => {
    const id = ++attempt.current;
    setState({ pending: true });
    try {
      const fix = await locateCurrent();
      if (id === attempt.current) setState({ pending: false, fix });
    } catch (error) {
      if (id === attempt.current) setState({ pending: false, error: error as LocationError });
    }
  }, []);
  useEffect(() => () => { attempt.current++; }, []);
  return { ...state, locate };
}
