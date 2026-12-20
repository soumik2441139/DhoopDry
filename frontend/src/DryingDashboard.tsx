import { ArrowRight, CloudRain, Droplets, Sun, Thermometer, Wind } from "lucide-react";
import { date, RecommendationSummary } from "./Results";
import type { S } from "./services/api";

const precision = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const shortHour = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
const value = (number: number | null | undefined, unit: string) =>
  number == null ? "Unavailable" : precision.format(number) + unit;
const score = (number: number | null | undefined) =>
  number == null ? "Unavailable" : number.toFixed(2);

function windowWeather(result: S["ComparisonResult"]) {
  const start = result.comparison.window?.start;
  if (!start) return undefined;
  const startTime = Date.parse(start);
  return result.weather.hours.find((hour) =>
    result.weather.radiation_temporal_basis === "preceding_hour_average"
      ? Date.parse(hour.timestamp) > startTime
      : Date.parse(hour.timestamp) >= startTime,
  );
}

type Props = { result: S["ComparisonResult"]; names: Record<string, string> };

export function DryingDashboard({ result, names }: Props) {
  const winner = result.spots.find((spot) => spot.spot_id === result.comparison.winner_spot_id);
  const displayed = winner ?? result.spots[0];
  const weather = windowWeather(result);
  const hours = displayed.hourly_conditions ?? [];
  const first = hours.findIndex((hour) => hour.timestamp === weather?.timestamp);
  const firstBar = Math.max(0, first - 1);
  const preview = hours.slice(firstBar, firstBar + 6);

  return (
    <section id="recommendation" className="stitch-result-stack">
      <article className="panel stitch-dominant-result">
        <div className="stitch-result-labels">
          {winner && <span><Sun size={16} aria-hidden="true" /> Suitability {score(winner.relative_opportunity_score)}</span>}
          {winner?.geometry_evidence && <small>{winner.geometry_evidence.replaceAll("_", " ")}</small>}
        </div>
        <RecommendationSummary comparison={result.comparison} names={names} />
        <a className="action-link" href="#details">Recommendation details <ArrowRight aria-hidden="true" /></a>
      </article>
      <a className="panel stitch-result-link" href="#hourly">
        <div className="stitch-result-labels">
          <h2>Hourly window</h2>
          <small>{names[displayed.spot_id] || displayed.spot_id}</small>
        </div>
        {preview.some((hour) => hour.relative_hourly_suitability != null) ? (
          <div className="stitch-hour-strip" aria-label="Preview of hourly drying suitability">
            {preview.map((hour) => (
              <div key={hour.timestamp} data-visibility={hour.solar_visibility}>
                <span className="stitch-hour-track" title={`Suitability ${score(hour.relative_hourly_suitability)}`}>
                  <i style={{ height: `${100 * (hour.relative_hourly_suitability ?? 0)}%` }} />
                </span>
                <small>{shortHour.format(new Date(hour.timestamp))}</small>
              </div>
            ))}
          </div>
        ) : <p>Hourly suitability unavailable.</p>}
      </a>
      {weather && (
        <div className="stitch-weather-pair" aria-label={`Weather at ${date(weather.timestamp)}`}>
          <div className="panel"><small>Temperature and humidity</small><strong>{value(weather.temperature_c, " °C")} · {value(weather.relative_humidity_pct, "%")}</strong></div>
          <div className="panel"><small>Wind and rain chance</small><strong>{value(weather.wind_speed_mps, " m/s")} · {value(weather.precipitation_probability_pct, "%")}</strong></div>
        </div>
      )}
      <a className="panel stitch-result-link" href="#comparison">
        <div className="stitch-result-labels"><h2>{winner ? "Other spots today" : "Drying spots today"}</h2><ArrowRight aria-hidden="true" /></div>
        <ul className="stitch-score-list">
          {result.spots.filter((spot) => spot !== winner).map((spot) => (
            <li key={spot.spot_id}><span>{names[spot.spot_id] || spot.spot_id}</span><strong>{score(spot.relative_opportunity_score)}</strong></li>
          ))}
        </ul>
        <span className="inline-link">See spot comparison</span>
      </a>
      <a className="inline-link" href="#advisor">Drying Advisor</a>
    </section>
  );
}

export function DryingDetails({ result, names }: Props) {
  const weather = windowWeather(result);
  const winner = result.spots.find((spot) => spot.spot_id === result.comparison.winner_spot_id);
  const hour = winner?.hourly_conditions?.find((sample) => sample.timestamp === weather?.timestamp);
  const factors = [
    { label: "Estimated local sunlight", shown: value(hour?.estimated_local_horizontal_wm2, " W/m²"), icon: Sun },
    { label: "Temperature", shown: value(weather?.temperature_c, " °C"), icon: Thermometer },
    { label: "Relative humidity", shown: value(weather?.relative_humidity_pct, "%"), icon: Droplets },
    { label: "Wind", shown: value(weather?.wind_speed_mps, " m/s"), icon: Wind },
    { label: "Rain chance", shown: value(weather?.precipitation_probability_pct, "%"), icon: CloudRain },
  ];

  return (
    <section id="details" aria-labelledby="recommendation-details-title" className="stitch-result-stack">
      <h2 id="recommendation-details-title">Recommendation details</h2>
      <article className="panel stitch-dominant-result">
        <RecommendationSummary comparison={result.comparison} names={names} />
      </article>
      <article className="panel">
        <h3>What drives this score</h3>
        {weather && <p>Forecast at {date(weather.timestamp)}</p>}
        <dl className="stitch-factor-list">
          {factors.map(({ label, shown, icon: Icon }) => (
            <div key={label}><dt><Icon size={18} aria-hidden="true" />{label}</dt><dd>{shown}</dd></div>
          ))}
        </dl>
      </article>
      <article className="panel">
        <h3>Evidence and uncertainty</h3>
        <p>{result.uncertainty.explanation}</p>
        {result.uncertainty.missing_inputs.length > 0 && (
          <ul>{result.uncertainty.missing_inputs.map((missing) => <li key={missing}>{missing}</li>)}</ul>
        )}
        <p>Weather source · {result.weather.provenance.source}</p>
      </article>
      <a className="action-link" href="#comparison">Compare spots <ArrowRight aria-hidden="true" /></a>
      <a className="inline-link" href="#recommendation">Back to dashboard</a>
    </section>
  );
}
