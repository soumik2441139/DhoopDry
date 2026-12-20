import type { S } from "./services/api";

export function provenanceLabel({
  source,
  classification,
}: S["DataProvenance"]) {
  // SkyScan uses this API classification for both manual angles and camera-assisted ones.
  if (source === "skyscan" && classification === "sensor_estimated") {
    return "user-supplied horizon estimates";
  }
  return classification.replaceAll("_", " ");
}
