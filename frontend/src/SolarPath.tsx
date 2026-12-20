import type { S } from "./services/api";

export function SolarPath({
  trajectory,
  selected,
}: {
  trajectory: S["SolarPosition"][];
  selected?: S["SolarPosition"];
}) {
  const samples = trajectory
    .map(({ timestamp, elevation_deg }) => ({ time: Date.parse(timestamp), elevation: elevation_deg }))
    .filter(({ time, elevation }) => Number.isFinite(time) && Number.isFinite(elevation))
    .sort((a, b) => a.time - b.time);
  if (samples.length < 2) return null;
  const first = samples[0].time;
  const span = Math.max(1, samples[samples.length - 1].time - first);
  const x = (time: number) => 16 + 288 * (time - first) / span;
  const y = (elevation: number) => 80 - (2 * elevation) / 3;
  const points = samples.map(({ time, elevation }) => `${x(time)},${y(elevation)}`).join(" ");

  return (
    <figure className="solar-path">
      <svg viewBox="0 0 320 148" role="img" aria-label="Modelled solar elevation across the forecast. The dashed horizontal line marks zero degrees.">
        <path d="M16 80H304" stroke="currentColor" opacity="0.6" strokeDasharray="4 4" />
        <polyline points={points} fill="none" stroke="#F4B942" strokeWidth="2.5" />
        {selected && (
          <circle cx={x(Date.parse(selected.timestamp))} cy={y(selected.elevation_deg)} r="5" fill="#F4B942" stroke="#182B38" strokeWidth="1.5" />
        )}
      </svg>
      <figcaption>Modelled solar elevation over the forecast</figcaption>
    </figure>
  );
}
