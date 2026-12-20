import { useEffect, useRef, useState } from "react";
import { provenanceLabel } from "./provenance-label";
import { horizonEvidence, message, type S } from "./services/api";

const directions = [
  [0, "N"],
  [90, "E"],
  [180, "S"],
  [270, "W"],
  [360, "N"],
] as const;
const sourceName = {
  buildings: "Buildings",
  terrain: "Terrain",
  skyscan: "SkyScan",
};

export function HorizonChart({ evidence }: { evidence: S["HorizonEvidence"] }) {
  const [bearing, select] = useState("");
  const ray =
    evidence.rays.find((r) => String(r.azimuth_deg) === bearing) ??
    evidence.rays[0];
  const supported = evidence.rays.filter((r) => r.elevation_deg != null).length;
  const lower = Math.min(0, ...evidence.rays.map((r) => r.elevation_deg ?? 0));
  const x = (azimuth: number) => 24 + azimuth;
  const y = (angle: number) => 12 + ((90 - angle) * 90) / (90 - lower);
  const provenance = evidence.profile.geometry_provenance;
  return (
    <div>
      <p>
        {supported} of {evidence.rays.length} directions supported
        {evidence.rays.length > 0 &&
          ` (${Math.round((100 * supported) / evidence.rays.length)}%)`}
        .
        {supported < evidence.rays.length &&
          " Add SkyScan measurements at this spot to fill some gaps."}
      </p>
      <svg
        className="horizon-chart"
        viewBox="0 0 408 132"
        role="img"
        aria-label="Obstruction elevation by compass bearing. Amber dots are supported angles. Crosses mark unknown directions."
      >
        <line
          x1={24}
          x2={384}
          y1={y(0)}
          y2={y(0)}
          stroke="currentColor"
          opacity="0.35"
        />
        <text x="0" y="16">
          90°
        </text>
        <text x="0" y={y(0) + 4}>
          0°
        </text>
        {directions.map(([angle, name]) => (
          <text key={angle} x={x(angle)} y="128" textAnchor="middle">
            {name}
          </text>
        ))}
        {evidence.rays.map((r) => {
          const px = x(r.azimuth_deg);
          return r.elevation_deg == null ? (
            <path
              key={r.azimuth_deg}
              d={`M${px - 1.5} 108l3 4m0 -4l-3 4`}
              stroke="currentColor"
              opacity="0.55"
            />
          ) : (
            <circle
              key={r.azimuth_deg}
              cx={px}
              cy={y(r.elevation_deg)}
              r={r === ray ? 4 : 2.5}
              fill={r.used_sources.includes("skyscan") ? "#21665c" : "#ad5400"}
            />
          );
        })}
      </svg>
      <p>
        Amber shows model estimates. Green includes SkyScan. Crosses show
        unknown angles.
      </p>
      {provenance && (
        <p>
          {provenance.source} · {provenanceLabel(provenance)}.{" "}
          {provenance.details}
        </p>
      )}
      {evidence.profile.sky_view_factor != null && (
        <p>
          Estimated fraction of visible sky{" "}
          {evidence.profile.sky_view_factor.toFixed(2)}.
        </p>
      )}
      {evidence.profile.missing_data?.map((note) => (
        <p key={note}>{note}</p>
      ))}
      {ray && (
        <details>
          <summary>Inspect a direction</summary>
          <label>
            Compass bearing
            <select
              value={ray.azimuth_deg}
              onChange={(event) => select(event.target.value)}
            >
              {evidence.rays.map((r) => (
                <option key={r.azimuth_deg} value={r.azimuth_deg}>
                  {r.azimuth_deg}°
                </option>
              ))}
            </select>
          </label>
          <p>
            {ray.elevation_deg == null
              ? "Obstruction angle unknown"
              : `Obstruction angle ${ray.elevation_deg.toFixed(1)}°`}
            {ray.uncertainty_deg != null &&
              ` · ±${ray.uncertainty_deg}° reported uncertainty`}
            {ray.used_sources.length > 0 &&
              ` · ${ray.used_sources.map((source) => sourceName[source]).join(", ")}`}
          </p>
          {ray.building_height_evidence.length > 0 && (
            <p>
              Building height evidence ·{" "}
              {ray.building_height_evidence.join(", ")}
            </p>
          )}
          {ray.missing.length > 0 && (
            <p>Missing evidence · {ray.missing.join(", ")}</p>
          )}
        </details>
      )}
    </div>
  );
}

export function Geometry({
  name,
  request,
  evidence,
  unavailable,
  invalidated,
  save,
}: {
  name: string;
  request: S["HorizonRequest"] | undefined;
  evidence: S["HorizonEvidence"] | undefined;
  unavailable?: string;
  invalidated?: boolean;
  save: (evidence: S["HorizonEvidence"] | undefined) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; missing: boolean }>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const supported =
    evidence?.rays.filter((ray) => ray.elevation_deg != null).length ?? 0;
  const coverage =
    supported === 0
      ? "none"
      : supported === evidence?.rays.length
        ? "complete"
        : "partial";

  async function check() {
    if (!request) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const result = await horizonEvidence(request, controller.signal);
      if (!controller.signal.aborted) save(result);
    } catch (reason) {
      if (!controller.signal.aborted)
        setError({
          message: message(reason),
          missing:
            typeof reason === "object" &&
            reason !== null &&
            "code" in reason &&
            reason.code === "missing_geometry",
        });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section aria-label={`${name} shade evidence`} className="geometry-spot">
      <h3>{name}</h3>
      {!busy && !error && !evidence && !unavailable && (
        <p className="evidence-status">
          {invalidated
            ? "Spot details changed. Check shade again for this spot."
            : "Surroundings have not been checked."}
        </p>
      )}
      {!busy && evidence && !error && (
        <p className="evidence-status" data-coverage={coverage}>
          {coverage === "complete"
            ? "Directional evidence available"
            : coverage === "partial"
              ? "Partial directional evidence"
              : "No supported directions"}
        </p>
      )}
      <button type="button" disabled={!request || busy} onClick={check}>
        Check automatic shade for {name}
      </button>
      {unavailable && <p>{unavailable}</p>}
      {busy && <p role="status">Checking surroundings for {name}…</p>}
      {error && (
        <p role="alert">
          {error.missing
            ? "Detailed shade is unavailable here."
            : "The shade check failed. You can retry."}{" "}
          {error.message} You can continue with SkyScan or weather estimates.
        </p>
      )}
      {evidence && (
        <>
          <HorizonChart evidence={evidence} />
          <button type="button" disabled={busy} onClick={() => save(undefined)}>
            Remove automatic shade for {name}
          </button>
        </>
      )}
    </section>
  );
}
