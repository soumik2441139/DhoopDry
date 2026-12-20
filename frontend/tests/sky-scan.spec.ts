import { expect, test } from "@playwright/test";
import { heightAboveObserver, projectSun, skylineCandidate } from "../src/services/skyScan";

test("sun projection uses true-north calibration and clips off-screen points", () => {
  const calibration = {
    trueHeadingDeg: 350, elevationDeg: 20, rollDeg: 0, horizontalFovDeg: 60, verticalFovDeg: 40,
  };
  expect(projectSun({ azimuth_deg: 350, elevation_deg: 20 }, calibration)).toEqual({ x: 0.5, y: 0.5 });
  expect(projectSun({ azimuth_deg: 5, elevation_deg: 20 }, calibration)!.x).toBeGreaterThan(0.5);
  expect(projectSun({ azimuth_deg: 170, elevation_deg: 20 }, calibration)).toBeNull();
  expect(projectSun({ azimuth_deg: 350, elevation_deg: -2 }, calibration)).toBeNull();
  expect(heightAboveObserver(12, 45)).toBeCloseTo(12);
  expect(heightAboveObserver(0, 45)).toBeNull();
});

test("the local contrast heuristic rejects flat and incoherent samples", () => {
  const width = 96;
  const height = 64;
  const data = new Uint8ClampedArray(width * height * 4);
  const frame = { width, height, data, colorSpace: "srgb" } as ImageData;
  expect(skylineCandidate(frame)).toBeNull();
  for (let y = 0; y < 28; y++) {
    for (let i = y * width * 4; i < (y + 1) * width * 4; i++) data[i] = 200;
  }
  const edge = skylineCandidate(frame);
  expect(edge).not.toBeNull();
  expect(edge!.y).toBeCloseTo(28 / height, 1);
  expect(edge!.edgeStrength).toBeGreaterThan(0.6);
});
