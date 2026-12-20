import { useState, useEffect } from "react";
import {
  CalendarClock,
  CloudRain,
  Droplets,
  Sun,
  Thermometer,
  Wind,
} from "lucide-react";
import { HorizonChart } from "./Geometry";
import { SolarPath } from "./SolarPath";
import { ExposureRibbons, HourlyCurves } from "./ForecastCharts";
import { provenanceLabel } from "./provenance-label";
import { validation, message, type S } from "./services/api";
import { feedbackPreferences, saveFeedbackPreferences } from "./services/feedback";
import comparisonIllustration from "./stitch-comparison.svg";
export const date = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
const clean = (s: string) => s.replaceAll("_", " ");
const measurement = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const formatScore = (score: number | null | undefined) => {
  if (score == null) return "Unavailable";
  if (score > 0 && score < 0.005) return "<0.01";
  if (score < 1 && score >= 0.995) return ">0.99";
  return score.toFixed(2);
};
function Source({ item: i }: { item: S["DataProvenance"] }) {
  return (
    <p>
      {i.source} · {provenanceLabel(i)} · retrieved {date(i.retrieved_at)}{" "}
      {i.dataset_resolution_m != null && " · " + i.dataset_resolution_m + " m"}{" "}
      {i.dataset_age_hours != null && " · " + i.dataset_age_hours + " h old"}{" "}
      {i.details}
    </p>
  );
}
export function Method({ data }: { data?: S["ComparisonResult"] }) {
  const [info, set] = useState<S["ValidationSummary"]>(),
    [error, fail] = useState("");
  const [feedback, setFeedback] = useState(feedbackPreferences);
  function changeFeedback(key: keyof typeof feedback, checked: boolean) {
    const updated = { ...feedback, [key]: checked };
    saveFeedbackPreferences(updated);
    setFeedback(updated);
  }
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
    <section className="panel" id="evidence">
      <h1 className="screen-title">Scientific insights</h1>
      <article className="stitch-method-flow">
        <h2>How suitability is derived</h2>
        <ul>
          <li><strong>Weather</strong><span>{data?.weather.provenance.source || "Forecast inputs"}</span></li>
          <li><strong>Solar position</strong><span>Modelled angles</span></li>
          <li><strong>Horizon</strong><span>Geometry and SkyScan</span></li>
        </ul>
        <p>Forecast weather, available shade evidence and modelled sunlight inform the suitability estimate.</p>
      </article>
      <h2>How the forecast works</h2>
      <p>
        Warmer, drier air, stronger wind and more received sunlight generally
        raise the suitability score. Rain lowers it, with a smaller penalty at
        spots marked as sheltered. The solar model uses the local horizon to
        estimate when obstructions block direct sun. SkyScan adds your own
        horizon estimates where local shade data is missing.
      </p>
      <p>
        The ranking compares drying conditions. Observed measurements, model
        estimates and simulated geometry have different sources. A ranking
        cannot guarantee dry clothes by a particular time.
      </p>
      {data && (
        <article className="stitch-provenance-card">
          <h3>Data provenance</h3>
          <p>{data.model.model_version} · {data.model.validation_status}</p>
          <p>
            {data.uncertainty.explanation}{" "}
            {data.uncertainty.missing_inputs.join(", ")}
          </p>
          <Source item={data.weather.provenance} />
          {data.provenance.map((item, i) => (
            <Source key={i} item={item} />
          ))}
          <p>{data.weather.quality_notes.join(" ")}</p>
        </article>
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
      <fieldset className="stitch-feedback-settings">
        <legend>Interaction feedback</legend>
        <label>
          Interaction sounds
          <input type="checkbox" checked={feedback.sounds} onChange={(event) => changeFeedback("sounds", event.target.checked)} />
        </label>
        <label>
          Haptic feedback
          <input type="checkbox" checked={feedback.haptics} onChange={(event) => changeFeedback("haptics", event.target.checked)} />
        </label>
      </fieldset>
      {import.meta.env.VITE_BUILD_REF && <p>Build {import.meta.env.VITE_BUILD_REF}</p>}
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
        <h2 className="window-time">
          <CalendarClock size={19} aria-hidden="true" />
          <span>
            {date(window.start)} –{" "}
            {new Date(window.start).toDateString() ===
            new Date(window.end).toDateString()
              ? new Date(window.end).toLocaleTimeString("en-GB", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : date(window.end)}
          </span>
        </h2>
      )}
      {rain && (
        <div className="window-rain" aria-label="Rain risk in this window">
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
      <p className="recommendation-detail">{comparison.explanation}</p>
    </>
  );
}

export function Results({
  data: d,
  names,
  evidence,
  edit,
  sunlight,
}: {
  data: S["ComparisonResult"];
  names: Record<string, string>;
  evidence: Record<string, S["HorizonEvidence"] | undefined>;
  edit: () => void;
  sunlight: boolean;
}) {
  const [id, pick] = useState(d.comparison.winner_spot_id);
  const spot = d.spots.find((s) => s.spot_id === id) || d.spots[0];
  const times = [
    ...new Set(
      [
        ...d.weather.hours,
        ...d.spots.flatMap((s) => [
          ...s.hourly_exposure,
          ...(s.hourly_conditions ?? []),
        ]),
      ]
        .map((h) => Date.parse(h.timestamp))
        .filter(Number.isFinite),
    ),
  ].sort((a, b) => a - b);
  const windowStart = d.comparison.window?.start;
  const [index, slide] = useState(
    windowStart
      ? Math.max(
          0,
          times.findIndex((t) =>
            d.weather.radiation_temporal_basis === "preceding_hour_average"
              ? t > Date.parse(windowStart)
              : t >= Date.parse(windowStart),
          ),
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
  const position = spot.solar_trajectory?.find(
    (sample) => Date.parse(sample.timestamp) === Date.parse(hourly?.solar_position_timestamp ?? ""),
  );
  const solarDay = position && spot.solar_day_events?.find(
    (day) => day.sunrise && day.sunset &&
      Date.parse(day.sunrise) <= Date.parse(position.timestamp) &&
      Date.parse(position.timestamp) <= Date.parse(day.sunset),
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
    ["Temperature", w?.temperature_c, " °C", Thermometer],
    ["Humidity", w?.relative_humidity_pct, "%", Droplets],
    ["Wind", w?.wind_speed_mps, " m/s", Wind],
    ["Rain chance", w?.precipitation_probability_pct, "%", CloudRain],
  ] as const;
  const radiation = [
    ["Estimated local horizontal", hourly?.estimated_local_horizontal_wm2 ?? (
      hourly?.received_direct_wm2 != null && hourly.received_diffuse_wm2 != null
        ? hourly.received_direct_wm2 + hourly.received_diffuse_wm2
        : null
    )],
    ["Weather-based estimate · open sky for unknown shade",
      hourly?.horizontal_fallback_wm2 ?? (hourly?.open_sky_fallback ? sun?.incoming_radiation_wm2 : null)],
    ["Received direct", hourly?.received_direct_wm2],
    ["Received diffuse", hourly?.received_diffuse_wm2],
    ["Forecast global horizontal", w?.solar_irradiance_wm2],
    ["Forecast direct horizontal", w?.direct_radiation_wm2],
    ["Forecast diffuse horizontal", w?.diffuse_radiation_wm2],
    ["Forecast direct normal", w?.direct_normal_irradiance_wm2],
    ...(hourly?.estimated_vertical_direct_wm2 != null
      ? [["Estimated direct on the facing vertical plane", hourly.estimated_vertical_direct_wm2] as const]
      : []),
  ] as const;
  return (
    <>
      <section className="panel" id="comparison">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Compare spots</h2>
          <button onClick={edit}>Edit location or spots</button>
        </div>
        <figure className="stitch-comparison-illustration">
          <img src={comparisonIllustration} alt="Cross-section of example buildings with sunlight reaching a rooftop and an obstruction shading a courtyard." />
          <figcaption>Illustration of how nearby structures can change exposure.</figcaption>
        </figure>
        <p>
          Best-window drying suitability on a 0–1 scale. Higher scores indicate
          better estimated conditions. These scores do not change with the hour
          slider. Select a spot to inspect its hourly weather and sunlight.
        </p>
        <ExposureRibbons spots={d.spots} names={names} />
        <div className="comparison-grid">
          {d.spots.map((s) => (
            <button
              className="comparison-spot"
              key={s.spot_id}
              aria-pressed={s === spot}
              onClick={() => pick(s.spot_id)}
            >
              <span>
                {names[s.spot_id] || s.spot_id}{" "}
                <span className="sr-only">· best window </span>
              </span>
              <strong>{formatScore(s.relative_opportunity_score)}</strong>
            </button>
          ))}
        </div>
        <a className="inline-link" href="#hourly">
          Explore hourly forecast
        </a>
      </section>
      <section className="panel" id={sunlight ? "sunlight" : "hourly"}>
        <h2>
          <CalendarClock size={21} aria-hidden="true" /> {sunlight ? "Sunlight explorer" : "Hourly forecast"}
        </h2>
        {sunlight && <SolarPath trajectory={spot.solar_trajectory ?? []} selected={position} />}
        {!sunlight && times.length > 0 && (
          <div className="stitch-hour-overview">
            <article>
              <small>Best window</small>
              <strong>{windowStart ? date(windowStart) : "Unavailable"}</strong>
            </article>
            <article>
              <small>Selected hour</small>
              <strong>{date(new Date(times[index]).toISOString())}</strong>
            </article>
          </div>
        )}
        <p className="forecast-spot">{names[spot.spot_id] || spot.spot_id}</p>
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
            {!sunlight && (
              <HourlyCurves times={times} exposure={samples}
                suitability={new Map((spot.hourly_conditions ?? []).map((hour) => [
                  Date.parse(hour.timestamp), hour.relative_hourly_suitability,
                ]))}
                selected={index} />
            )}
            <h3 className="hour-label">
              {date(new Date(times[index]).toISOString())} · {solarStatus}
            </h3>
            {hourly ? (
              <p>
                Hourly drying suitability ·{" "}
                <strong>
                  {formatScore(hourly.relative_hourly_suitability)}
                </strong>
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
            <div
              className="chart"
              role="group"
              aria-label="Estimated horizontal radiation by forecast hour"
            >
              {times.map((t, i) => {
                const h = samples.get(t),
                  r = h?.incoming_radiation_wm2;
                return (
                  <button
                    key={t}
                    tabIndex={-1}
                    aria-label={`${date(new Date(t).toISOString())}, ${r == null ? "radiation unavailable" : `${measurement.format(r)} watts per square metre`}`}
                    aria-pressed={i === index}
                    data-radiation={
                      r == null
                        ? "missing"
                        : h?.sunlit == null
                          ? "unknown"
                          : h.sunlit
                            ? "sun"
                            : "shade"
                    }
                    onClick={() => slide(i)}
                    style={{
                      height:
                        r == null
                          ? "100%"
                          : Math.max(4, (r / peak) * 100) + "%",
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
              Estimated horizontal radiation · Grey indicates an open-sky estimate
              for unknown shade. Gold indicates a clear direct-sun direction.
              Stripes indicate missing radiation. Times use{" "}
              {Intl.DateTimeFormat().resolvedOptions().timeZone}.
            </p>
            <div className="weather-grid">
              {metrics.map(([name, value, unit, Icon]) => (
                <article key={name} className="weather-tile">
                  <Icon size={20} aria-hidden="true" />
                  <span>{name}</span>
                  <strong>
                    {value == null ? "Unavailable" : measurement.format(value) + unit}
                  </strong>
                </article>
              ))}
            </div>
            <p>
              Forecast rain amount{" "}
              {w?.precipitation_mm == null
                ? "unavailable"
                : `${measurement.format(w.precipitation_mm)} mm`}
              .
            </p>
            {!sunlight && <a className="inline-link" href="#sunlight">Explore sunlight</a>}
            <details className="insight-card" open={sunlight || undefined}>
              <summary>Sun position and local horizon</summary>
              {position ? (
                <p>Solar elevation {position.elevation_deg.toFixed(1)}° · Azimuth{" "}
                  {position.azimuth_deg.toFixed(1)}° clockwise from true north.</p>
              ) : (
                <p>Solar trajectory is unavailable in this forecast.</p>
              )}
              {solarDay && (
                <p>Sunrise {solarDay.sunrise && date(solarDay.sunrise)} · Solar noon{" "}
                  {solarDay.solar_noon && date(solarDay.solar_noon)} · Sunset{" "}
                  {solarDay.sunset && date(solarDay.sunset)}</p>
              )}
              {hourly && (
                <p>
                  Sunlight evaluated at {date(hourly.solar_position_timestamp)}{" "}
                  ·{" "}
                  {hourly.horizon_angle_deg == null
                    ? "Local horizon angle unavailable"
                    : `Local horizon ${hourly.horizon_angle_deg.toFixed(1)}°`}
                </p>
              )}
              {horizon && <HorizonChart evidence={horizon} />}
              <dl className="radiation-list">
                {radiation.map(([label, value]) => (
                  <div key={label}>
                    <dt>
                      <Sun size={16} aria-hidden="true" />
                      {label}
                    </dt>
                    <dd>{value == null ? "Unavailable" : `${measurement.format(value)} W/m²`}</dd>
                  </div>
                ))}
              </dl>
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
            {d.uncertainty.explanation}{" "}
            {d.uncertainty.missing_inputs.join(", ")}
          </p>
          <p>{spot.geometry_assumptions.join(" · ")}</p>
        </details>
        {sunlight && <a className="inline-link" href="#hourly">Back to hourly forecast</a>}
      </section>
    </>
  );
}
