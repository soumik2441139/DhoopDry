import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Point } from "./api";

export type NativePose = { heading: number; pitch: number; headingAccuracy?: number };
const sensor = registerPlugin<{
  start(point: Point): Promise<void>;
  stop(): Promise<void>;
  addListener(event: "pose", callback: (pose: NativePose) => void): Promise<PluginListenerHandle>;
}>("DhoopDryOrientation");

export const hasNativeOrientation = () => Capacitor.getPlatform() === "android";
export async function readNativeOrientation(point: Point, onPose: (pose: NativePose) => void) {
  const listener = await sensor.addListener("pose", onPose);
  try {
    await sensor.start(point);
  } catch (error) {
    await listener.remove();
    throw error;
  }
  return async () => {
    await Promise.allSettled([listener.remove(), sensor.stop()]);
  };
}

const radians = Math.PI / 180;
export type ViewCalibration = {
  trueHeadingDeg: number; elevationDeg: number; rollDeg: number;
  horizontalFovDeg: number; verticalFovDeg: number;
};

export function projectSun(
  sun: { azimuth_deg: number; elevation_deg: number }, calibration: ViewCalibration,
): { x: number; y: number } | null {
  if (sun.elevation_deg <= 0 || !Object.values(calibration).every(Number.isFinite) ||
      calibration.horizontalFovDeg <= 0 || calibration.horizontalFovDeg >= 179 ||
      calibration.verticalFovDeg <= 0 || calibration.verticalFovDeg >= 179) return null;
  const bearing = (sun.azimuth_deg - calibration.trueHeadingDeg) * radians;
  const sunElevation = sun.elevation_deg * radians;
  const aim = calibration.elevationDeg * radians;
  const forward = Math.cos(sunElevation) * Math.cos(bearing);
  const right = Math.cos(sunElevation) * Math.sin(bearing);
  const up = Math.sin(sunElevation);
  const depth = forward * Math.cos(aim) + up * Math.sin(aim);
  if (depth <= 0) return null;
  const cameraUp = up * Math.cos(aim) - forward * Math.sin(aim);
  const roll = calibration.rollDeg * radians;
  const x = 0.5 + (right * Math.cos(roll) + cameraUp * Math.sin(roll)) /
    (2 * depth * Math.tan(calibration.horizontalFovDeg * radians / 2));
  const y = 0.5 - (cameraUp * Math.cos(roll) - right * Math.sin(roll)) /
    (2 * depth * Math.tan(calibration.verticalFovDeg * radians / 2));
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

export function heightAboveObserver(distanceMeters: number, elevationDeg: number) {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0 || !Number.isFinite(elevationDeg) ||
      Math.abs(elevationDeg) >= 85) return null;
  return distanceMeters * Math.tan(elevationDeg * radians);
}

/** Suggest a coherent horizontal contrast boundary near the centre of a small local frame. */
export function skylineCandidate(frame: ImageData): { x: number; y: number; edgeStrength: number } | null {
  const { data, width, height } = frame;
  if (width < 16 || height < 16 || width > 128 || height > 128) return null;
  const candidates: number[] = [];
  let totalStrength = 0;
  function brightness(x: number, y: number) {
    const i = (y * width + x) * 4;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  for (let column = 2; column <= 8; column++) {
    const x = Math.round(width * column / 10);
    let best = 24, row = -1;
    for (let y = Math.ceil(height * 0.2); y < Math.floor(height * 0.8); y++) {
      const strength = brightness(x, y - 2) - brightness(x, y + 2);
      if (strength > best) {
        best = strength;
        row = y;
      }
    }
    if (row >= 0) {
      candidates.push(row);
      totalStrength += best;
    }
  }
  if (candidates.length < 5) return null;
  candidates.sort((a, b) => a - b);
  const median = candidates[Math.floor(candidates.length / 2)];
  if (candidates.filter((y) => Math.abs(y - median) <= height * 0.075).length < 5) return null;
  return { x: 0.5, y: median / height, edgeStrength: totalStrength / (255 * candidates.length) };
}
