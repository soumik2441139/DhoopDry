import { useState, useEffect } from "react";
import { HorizonChart } from "./Geometry";
import { validation, message, type S } from "./services/api";
export const date = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
const clean = (s: string) => s.replaceAll("_", " ");
const formatScore = (score: number | null | undefined) => {
  if (score == null) return "Unavailable";
  if (score > 0 && score < 0.005) return "<0.01";
  if (score < 1 && score >= 0.995) return ">0.99";
  return score.toFixed(2);
};
function Source({ item: i }: { item: S["DataProvenance"] }) {
  return (
    <p>
      {i.source} · {clean(i.classification)} · retrieved {date(i.retrieved_at)}{" "}
      {i.dataset_resolution_m != null && " · " + i.dataset_resolution_m + " m"}{" "}
      {i.dataset_age_hours != null && " · " + i.dataset_age_hours + " h old"}{" "}
      {i.details}
    </p>
  );
}
export function Method({ data }: { data?: S["ComparisonResult"] }) {
  const [info, set] = useState<S["ValidationSummary"]>(),
    [error, fail] = useState("");
  useEffect(() => {
    const c = new AbortController();
    validation(c.signal)
      .then(set)
      .catch((e) => {
        if (!c.signal.aborted) fail(message(e));
      });
    return () => c.abort();
  }, []);
  return (
    <section className="panel">
      <h2>How the forecast works</h2>
      <p>
        Weather models estimate temperature, moisture, wind and rain. The solar
        model compares the sun’s path with the local horizon to estimate light
        at each spot. Nearby walls and roofs can be missing. SkyScan adds your
        own horizon estimates.
      </p>
      <p>
        The ranking compares drying conditions. Observed measurements, model
        estimates and simulated geometry have different sources. A ranking
        cannot guarantee dry clothes by a particular time.
      </p>
      {data && (
        <>
          <h3>
            Sources · {data.model.model_version} ·{" "}
            {data.model.validation_status}
          </h3>
          <p>
            {data.uncertainty.explanation}{" "}
            {data.uncertainty.missing_inputs.join(", ")}
          </p>
          <Source item={data.weather.provenance} />
          {data.provenance.map((item, i) => (
            <Source key={i} item={item} />
          ))}
          <p>{data.weather.quality_notes.join(" ")}</p>
        </>
      )}
      <h3>Validation evidence</h3>
      {error ||
        (!info ? (
          "Loading evidence…"
        ) : info.evidence.length ? (
          info.evidence.map((v, i) => (
            <article key={i}>
              <b>
                {v.component} · {clean(v.status)}
              </b>
              <p>{v.method}</p>
              {Object.entries(v.metrics || {}).map(([k, n]) => (
                <p key={k}>
                  {clean(k)} · {n}
                </p>
              ))}
              {v.dataset_provenance && <Source item={v.dataset_provenance} />}
              <p>{v.limitations.join(" ")}</p>
            </article>
          ))
        ) : (
          <p>No validation evidence published yet.</p>
        ))}
    </section>
  );
}

export function RecommendationSummary({
  comparison,
  names,
}: {
  comparison: S["SpotComparison"];
  names: Record<string, string>;
}) {
  const {
    status,
    winner_spot_id: winner,
    window,
    desired_deadline: deadline,
  } = comparison;
  const cutoff = deadline ? new Date(deadline) : null;
  const cutoffTime = cutoff
    ?.toLocaleTimeString("en-US", {
      hour: "numeric",
      ...(cutoff.getMinutes() ? { minute: "2-digit" } : {}),
    })
    .replace(/AM$/, "a.m.")
    .replace(/PM$/, "p.m.");
  const title =
    status === "no_suitable_window"
      ? `No suitable window${cutoffTime ? ` before ${cutoffTime}` : ""}`
      : status === "no_clear_winner"
        ? `No clear winner${comparison.shade_unknown ? " · shade unknown" : ""}`
        : winner && (names[winner] || winner);
  const rain = window?.rain;
  return (
    <>
      {window && (
        <small>
          {status === "no_clear_winner"
            ? "Shared drying window"
            : "Best drying window"}
        </small>
      )}
      <h1 tabIndex={-1}>{title}</h1>
      {window && (
        <h2>
          {date(window.start)} –{" "}
          {new Date(window.start).toDateString() ===
          new Date(window.end).toDateString()
            ? new Date(window.end).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              })
            : date(window.end)}
        </h2>
      )}
      {rain && (
        <div aria-label="Rain risk in this window">
          <p>
            {rain.peak_hourly_rain_chance_pct == null ? (
              "Rain data unavailable"
            ) : (
              <>
                <strong>Peak hourly rain chance</strong>{" "}
                {rain.peak_hourly_rain_chance_pct}%
                {rain.chance_coverage === "partial" && " · Partial rain data"}
              </>
            )}
          </p>
          {rain.rain_possible && (
            <p role="alert">Rain may affect this drying window.</p>
          )}
        </div>
      )}
      <p>{comparison.explanation}</p>
    </>
  );
}

export function Results({
  data: d,
  names,
  evidence,
  edit,
}: {
  data: S["ComparisonResult"];
  names: Record<string, string>;
  evidence: Record<string, S["HorizonEvidence"] | undefined>;
  edit: () => void;
}) {
  const [id, pick] = useState(d.comparison.winner_spot_id);
  const spot = d.spots.find((s) => s.spot_id === id) || d.spots[0];
  const times = [
    ...new Set(
      [...d.weather.hours, ...d.spots.flatMap((s) => s.hourly_exposure)].map(
        (h) => Date.parse(h.timestamp),
      ),
    ),
  ].sort((a, b) => a - b);
  const windowStart = d.comparison.window?.start;
  const [index, slide] = useState(
    windowStart
      ? Math.max(
          0,
          times.findIndex((t) => t > Date.parse(windowStart)),
        )
      : 0,
  );
  const w = d.weather.hours.find(
    (h) => Date.parse(h.timestamp) === times[index],
  );
  const samples = new Map(
    spot.hourly_exposure.map((h) => [Date.parse(h.timestamp), h]),
  );
  const peak = Math.max(
    1,
    ...spot.hourly_exposure.map((h) => h.incoming_radiation_wm2 ?? 0),
  );
  const sun = samples.get(times[index]);
  const hourly = spot.hourly_conditions?.find(
    (hour) => Date.parse(hour.timestamp) === times[index],
  );
  const horizon = evidence[spot.spot_id];
  const solarStatus = hourly
    ? {
        night: "Night",
        direct_visible: "Direct sun geometrically possible",
        obstructed: "Direct sun obstructed",
        visibility_unknown: "Sunlight unknown",
      }[hourly.solar_visibility]
    : sun?.sunlit == null
      ? "Sunlight unknown"
      : sun.sunlit
        ? "Direct sun"
        : "No direct sun";
  const unknownHorizon = d.uncertainty.missing_inputs.includes(
    `${spot.spot_id}: horizon geometry`,
  );
  const metrics = [
    ["Received", sun?.incoming_radiation_wm2, " W/m²"],
    ["Received direct", hourly?.received_direct_wm2, " W/m²"],
    ["Received diffuse", hourly?.received_diffuse_wm2, " W/m²"],
    ["Temperature", w?.temperature_c, " °C"],
    ["Humidity", w?.relative_humidity_pct, "%"],
    ["Wind", w?.wind_speed_mps, " m/s"],
    ["Rain", w?.precipitation_mm, " mm"],
    ["Rain chance", w?.precipitation_probability_pct, "%"],
    ["Direct radiation", w?.direct_radiation_wm2, " W/m²"],
    ["Diffuse radiation", w?.diffuse_radiation_wm2, " W/m²"],
  ];
  return (
    <section className="panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Compare spots</h2>
        <button onClick={edit}>Edit location or spots</button>
      </div>
      <p>
        Best-window drying suitability on a 0–1 scale. Higher scores indicate
        better estimated conditions. These scores do not change with the hour
        slider. Select a spot to inspect its hourly weather and sunlight.
      </p>
      <div className="flex flex-wrap gap-2">
        {d.spots.map((s) => (
          <button
            className="grow"
            key={s.spot_id}
            aria-pressed={s === spot}
            onClick={() => pick(s.spot_id)}
          >
            {names[s.spot_id] || s.spot_id} · best window{" "}
            {formatScore(s.relative_opportunity_score)}
          </button>
        ))}
      </div>
      <p>{spot.geometry_assumptions.join(" · ")}</p>
      {spot.geometry_evidence && (
        <p>
          {clean(spot.geometry_evidence)} evidence ·{" "}
          {spot.daylight_hours_with_horizon} of {spot.daylight_hours} daylight
          forecast hours have a horizon angle.
        </p>
      )}
      {spot.geometry_provenance && <Source item={spot.geometry_provenance} />}
      {unknownHorizon && (
        <p>
          Obstructions are unknown. This score uses an open-sky estimate and
          actual sunlight may be lower. Add a SkyScan profile measured at this
          spot.
        </p>
      )}
      {times.length ? (
        <>
          <h3>
            {date(new Date(times[index]).toISOString())} · {solarStatus}
          </h3>
          {hourly ? (
            <p>
              Hourly drying suitability ·{" "}
              <strong>{formatScore(hourly.relative_hourly_suitability)}</strong>
              {hourly.open_sky_fallback && " · Includes an open-sky estimate"}
              {!hourly.radiation_data_available &&
                " · Forecast radiation unavailable"}
            </p>
          ) : (
            <p>
              Selected hour: weather and sunlight observations. Hourly drying
              suitability is unavailable.
            </p>
          )}
          <div className="chart">
            {times.map((t, i) => {
              const h = samples.get(t),
                r = h?.incoming_radiation_wm2;
              return (
                <button
                  key={t}
                  tabIndex={-1}
                  aria-label={date(new Date(t).toISOString())}
                  onClick={() => slide(i)}
                  style={{
                    height:
                      r == null ? "100%" : Math.max(4, (r / peak) * 100) + "%",
                    background:
                      r == null
                        ? "repeating-linear-gradient(45deg,#ddd 0 2px,transparent 2px 5px)"
                        : h?.sunlit == null
                          ? "#9e9e9e"
                          : h.sunlit
                            ? "#f3ac27"
                            : "#789cb4",
                    outline: i === index ? "2px solid #183950" : "",
                  }}
                />
              );
            })}
          </div>
          <input
            type="range"
            aria-label="Forecast hour"
            aria-valuetext={date(new Date(times[index]).toISOString())}
            min={0}
            max={times.length - 1}
            value={index}
            onChange={(e) => slide(+e.target.value)}
          />
          <p>
            Received radiation · Gold indicates direct sun. Grey indicates
            unknown direct sunlight. Stripes indicate missing radiation. Times
            use your device zone.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {metrics.map(([name, v, u]) => (
              <article key={name}>
                {name}
                <h3>{v == null ? "Unavailable" : v + String(u)}</h3>
              </article>
            ))}
          </div>
          <details>
            <summary>Sun position and local horizon</summary>
            <p>
              Solar trajectory is unavailable in this forecast. The service
              supplies sunlight status and obstruction angles for each hour.
            </p>
            {hourly && (
              <p>
                Sunlight evaluated at {date(hourly.solar_position_timestamp)} ·{" "}
                {hourly.horizon_angle_deg == null
                  ? "Local horizon angle unavailable"
                  : `Local horizon ${hourly.horizon_angle_deg.toFixed(1)}°`}
              </p>
            )}
            {horizon && <HorizonChart evidence={horizon} />}
          </details>
          <p>
            {d.weather.provenance.source} · Radiation basis ·{" "}
            {clean(d.weather.radiation_temporal_basis)}
          </p>
        </>
      ) : (
        <p>Hourly data unavailable.</p>
      )}
      <details>
        <summary>Forecast limits</summary>
        <p>
          {d.uncertainty.explanation} {d.uncertainty.missing_inputs.join(", ")}
        </p>
      </details>
    </section>
  );
}
