import type { S } from "./services/api";

const hourLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric" });

export function ExposureRibbons({
  spots,
  names,
}: {
  spots: S["ComparisonSpotResult"][];
  names: Record<string, string>;
}) {
  const times = [...new Set(spots.flatMap((spot) =>
    (spot.hourly_conditions ?? []).map((hour) => Date.parse(hour.timestamp)),
  ))].filter(Number.isFinite).sort((a, b) => a - b);
  if (!times.length) return null;
  return (
    <section className="stitch-exposure-ribbons" aria-labelledby="exposure-ribbons-title">
      <h3 id="exposure-ribbons-title">Direct sunlight by hour</h3>
      {spots.map((spot) => {
        const hours = new Map((spot.hourly_conditions ?? []).map((hour) => [
          Date.parse(hour.timestamp), hour.solar_visibility,
        ]));
        return (
          <div key={spot.spot_id}>
            <strong>{names[spot.spot_id] || spot.spot_id}</strong>
            <div className="stitch-ribbon" role="list" aria-label="Hourly sunlight conditions">
              {times.map((time) => {
                const visibility = hours.get(time) ?? "visibility_unknown";
                const label = {
                  direct_visible: "Direct sun",
                  obstructed: "Obstructed",
                  night: "Night",
                  visibility_unknown: "Unknown",
                }[visibility];
                return <span key={time} role="listitem" data-visibility={visibility}
                  aria-label={`${hourLabel.format(time)} · ${label}`} title={`${hourLabel.format(time)} · ${label}`} />;
              })}
            </div>
          </div>
        );
      })}
      <p>Gold marks direct sun. Blue marks obstruction. Stripes mark unknown visibility.</p>
    </section>
  );
}

export function HourlyCurves({
  times,
  exposure,
  suitability,
  selected,
}: {
  times: number[];
  exposure: Map<number, S["SolarExposure"]>;
  suitability: Map<number, number | null>;
  selected: number;
}) {
  if (times.length < 2) return null;
  const values = times.map((time) => exposure.get(time)?.incoming_radiation_wm2 ?? null);
  const relative = times.map((time) => suitability.get(time) ?? null);
  if (values.every((value) => value == null) && relative.every((value) => value == null)) return null;
  const peak = Math.max(1, ...values.map((value) => value ?? 0));
  const x = (index: number) => 12 + index * 306 / (times.length - 1);
  const path = (series: (number | null)[], maximum: number) => series.map((value, index) => {
    if (value == null) return "";
    const command = index === 0 || series[index - 1] == null ? "M" : "L";
    return `${command}${x(index)},${114 - 100 * value / maximum}`;
  }).join(" ");
  return (
    <figure className="stitch-hourly-curves">
      <h3>Solar and suitability curve</h3>
      <svg viewBox="0 0 330 130" role="img"
        aria-label="Estimated horizontal radiation and hourly suitability. The dashed marker follows the selected forecast hour.">
        <path d="M12 114H318" stroke="var(--line)" />
        <path d={path(values, peak)} fill="none" stroke="#bc6d12" strokeWidth="3" />
        <path d={path(relative, 1)} fill="none" stroke="var(--focus)" strokeWidth="2" />
        <path d={`M${x(selected)} 10V114`} stroke="currentColor" strokeDasharray="4 4" />
      </svg>
      <figcaption>Amber shows radiation on a 0–{Math.round(peak)} W/m² scale. Blue shows suitability on a 0–1 scale.</figcaption>
    </figure>
  );
}
