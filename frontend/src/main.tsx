import { lazy, Suspense } from "react";
import { Capacitor } from "@capacitor/core";
import { Results, Method, RecommendationSummary } from "./Results";
import { Geometry } from "./Geometry";
const SpotMap = lazy(() => import("./Map"));
const Scan = lazy(() =>
  import("./Scan").then((module) => ({ default: module.Scan })),
);
import { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Sun,
  LocateFixed,
  MapPin,
  House,
  Building2,
  Trees,
  Check,
  ArrowRight,
  SlidersHorizontal,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./style.css";
import { demo, plan, message, type S, type Point } from "./services/api";
const spots = [
  { id: "roof", name: "Rooftop", type: "rooftop", icon: House },
  { id: "balcony", name: "Balcony", type: "balcony", icon: Building2 },
  { id: "yard", name: "Courtyard", type: "courtyard", icon: Trees },
] as const;
const cities: Record<string, number[]> = {
  Bhubaneswar: [20.2961, 85.8245],
  Delhi: [28.6139, 77.209],
  Kolkata: [22.5726, 88.3639],
  Mumbai: [19.076, 72.8777],
  Bengaluru: [12.9716, 77.5946],
  Chandigarh: [30.7333, 76.7794],
};
function App() {
  const [city, citySet] = useState("Bhubaneswar"),
    [coords, setCoords] = useState(cities.Bhubaneswar.map(String));
  const [ids, select] = useState(["roof", "balcony"]),
    [heights, setHeight] = useState<Record<string, string>>({
      roof: "12",
      balcony: "4",
      yard: "1",
    });
  const [result, show] = useState<S["ComparisonResult"]>(),
    [busy, status] = useState(""),
    [error, fail] = useState("");
  const [pins, pin] = useState<Record<string, Point>>({}),
    [target, aim] = useState(""),
    [mapped, map] = useState(false),
    [method, explain] = useState(false);
  const [profiles, apply] = useState<Record<string, S["SkyScanProfile"]>>({}),
    [scanning, focus] = useState("");
  const [deadline, setDeadline] = useState("");
  const [spotNames, rename] = useState<Record<string, string>>({});
  const [sheltered, setSheltered] = useState<Record<string, boolean>>({});
  const [evidence, setEvidence] = useState<
    Record<string, S["HorizonEvidence"] | undefined>
  >({});
  const active = useRef<AbortController | null>(null);
  const location: Point = {
    latitude: Number(coords[0]),
    longitude: Number(coords[1]),
  };
  const valid = coords.every(
    (c, i) => c.trim() && Math.abs(Number(c)) <= (i ? 180 : 90),
  );
  function reset() {
    active.current?.abort();
    show(undefined);
    fail("");
    status("");
  }
  function move(name: string, p: string[]) {
    reset();
    apply({});
    setEvidence({});
    focus("");
    pin({});
    aim("");
    citySet(name);
    setCoords(p);
  }
  function locate() {
    reset();
    if (!navigator.geolocation)
      return fail("Location unavailable. Choose a city or enter coordinates.");
    const c = (active.current = new AbortController());
    status("Locating…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (!c.signal.aborted)
          move(
            "",
            [p.coords.latitude, p.coords.longitude].map((n) => n.toFixed(6)),
          );
      },
      () => {
        if (!c.signal.aborted) {
          status("");
          fail("Location unavailable. Choose a city or enter coordinates.");
        }
      },
      { timeout: 10000 },
    );
  }
  useEffect(() => {
    if (busy !== "Checking sunlight and weather…") return;
    const timer = window.setTimeout(
      () =>
        status((current) =>
          current === "Checking sunlight and weather…"
            ? "Still checking the forecast. The first request can take a little longer."
            : current,
        ),
      8000,
    );
    return () => window.clearTimeout(timer);
  }, [busy]);
  const chosen = spots.filter((s) => ids.includes(s.id));
  const names = Object.fromEntries(
    chosen.map((s) => [s.id, spotNames[s.id]?.trim() || s.name]),
  );
  const mappedEvidence = evidence[target];
  async function run(submittedDeadline: string) {
    reset();
    focus("");
    setDeadline(submittedDeadline);
    const c = (active.current = new AbortController());
    status("Checking sunlight and weather…");
    try {
      const deadlineDate = submittedDeadline
        ? new Date(submittedDeadline)
        : null;
      if (deadlineDate && !Number.isFinite(deadlineDate.getTime()))
        throw Error("Enter a valid date and time for the cutoff.");
      const data = await plan(
        {
          location,
          forecast_hours: 24,
          desired_deadline: deadlineDate?.toISOString(),
          spots: chosen.map((s) => ({
            spot_id: s.id,
            name: names[s.id],
            type: s.type,
            location: pins[s.id] || location,
            observer_height_m: Number(heights[s.id]),
            overhead_obstruction: sheltered[s.id] ? "rain shelter" : undefined,
            horizon_profile: evidence[s.id]?.profile.samples.length
              ? evidence[s.id]?.profile
              : profiles[s.id]?.horizon,
            geometry_assumptions: [
              "Height above ground from planner settings",
              evidence[s.id]?.profile.samples.length
                ? "Automatic horizon evidence checked for this spot"
                : profiles[s.id]
                  ? "User-reviewed SkyScan horizon"
                  : "No manual horizon supplied",
            ],
          })),
        },
        c.signal,
      );
      if (!data?.comparison || !data.weather?.hours || !data.spots?.length)
        throw Error("Incomplete forecast. Try again.");
      if (!c.signal.aborted) show(data);
    } catch (e) {
      if (!c.signal.aborted) fail(message(e));
    } finally {
      if (!c.signal.aborted) status("");
    }
  }
  useEffect(() => {
    if (result) document.querySelector("h1")?.focus();
  }, [result]);
  useEffect(() => {
    if (Capacitor.getPlatform() !== "android") return;
    let subscribed = true;
    const listener = import("@capacitor/app").then(({ App: NativeApp }) =>
      NativeApp.addListener("backButton", () => {
        if (!subscribed) return;
        if (method) explain(false);
        else if (scanning) focus("");
        else if (mapped) map(false);
        else if (result) show(undefined);
        else void NativeApp.minimizeApp();
      }),
    );
    return () => {
      subscribed = false;
      void listener.then((handle) => handle.remove());
    };
  }, [method, scanning, mapped, result]);
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <b className="logo">
            <Sun />
            DhoopDry
          </b>
          <button onClick={() => explain(!method)}>
            {method ? "Back to planner" : "Method & evidence"}
          </button>
        </div>
      </header>
      <main className="wrap">
        {demo && (
          <p role="alert">
            Synthetic development example · Fixed rooftop and balcony results,
            unrelated to your inputs
          </p>
        )}
        {method ? (
          <Method data={result} />
        ) : (
          <>
            <section className="hero">
              <div>
                {result ? (
                  <RecommendationSummary
                    comparison={result.comparison}
                    names={names}
                  />
                ) : (
                  <>
                    <small>Laundry planner</small>
                    <h1 tabIndex={-1}>
                      Find your best
                      <br />
                      drying window.
                    </h1>
                    <p>
                      Compare sunlight, wind and rain across your drying spots
                      for the next 24 hours.
                    </p>
                  </>
                )}
              </div>
            </section>
            {result ? (
              <Results
                data={result}
                names={names}
                evidence={evidence}
                edit={reset}
              />
            ) : (
              <form
                className="panel"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(
                    String(new FormData(e.currentTarget).get("deadline") ?? ""),
                  );
                }}
              >
                <div className="columns">
                  <section>
                    <h2>
                      <MapPin />
                      Your location
                    </h2>
                    <label htmlFor="planner-city">Choose a city</label>
                    <div className="flex gap-2">
                      <select
                        id="planner-city"
                        value={city}
                        onChange={(e) =>
                          move(
                            e.target.value,
                            cities[e.target.value]?.map(String) || coords,
                          )
                        }
                      >
                        {Object.keys(cities).map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                        <option value="">Coordinates</option>
                      </select>
                      <button type="button" onClick={locate}>
                        <LocateFixed />
                        Locate me
                      </button>
                    </div>
                    {city ? (
                      <p>
                        Using the city centre. For a precise location, select
                        Coordinates or use Locate me.
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        {["Latitude", "Longitude"].map((n, i) => (
                          <label key={n}>
                            {n}
                            <input
                              type="number"
                              required
                              step="any"
                              min={i ? -180 : -90}
                              max={i ? 180 : 90}
                              value={coords[i]}
                              onChange={(e) =>
                                move(
                                  "",
                                  coords.map((v, j) =>
                                    i === j ? e.target.value : v,
                                  ),
                                )
                              }
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </section>
                  <section>
                    <h2>
                      <House />
                      Drying spots
                    </h2>
                    <div className="flex gap-2">
                      {spots.map((s) => (
                        <button
                          type="button"
                          className="spot"
                          key={s.id}
                          aria-pressed={ids.includes(s.id)}
                          onClick={() => {
                            reset();
                            focus("");
                            aim("");
                            select(
                              ids.includes(s.id)
                                ? ids.filter((i) => i !== s.id)
                                : [...ids, s.id],
                            );
                          }}
                        >
                          <s.icon />
                          {s.name}
                          {ids.includes(s.id) && <Check size={14} />}
                        </button>
                      ))}
                    </div>
                    <details>
                      <summary>
                        <SlidersHorizontal size={16} />
                        Spot heights above ground (m)
                      </summary>
                      <div className="flex gap-2">
                        {chosen.map((s) => (
                          <label key={s.id}>
                            {s.name}
                            <input
                              type="number"
                              min="0"
                              max="1000"
                              step="any"
                              required
                              value={heights[s.id]}
                              onChange={(e) => {
                                reset();
                                focus("");
                                setEvidence((current) => ({
                                  ...current,
                                  [s.id]: undefined,
                                }));
                                apply(
                                  Object.fromEntries(
                                    Object.entries(profiles).filter(
                                      ([id]) => id !== s.id,
                                    ),
                                  ),
                                );
                                setHeight({
                                  ...heights,
                                  [s.id]: e.target.value,
                                });
                              }}
                            />
                          </label>
                        ))}
                      </div>
                    </details>
                    {chosen.length > 0 && (
                      <details>
                        <summary>Spot names and rain shelter</summary>
                        <p>
                          A shelter changes the rain estimate. Measure the
                          horizon with SkyScan to account for a roof that also
                          blocks sunlight.
                        </p>
                        {chosen.map((s) => (
                          <fieldset key={s.id}>
                            <legend>{s.name}</legend>
                            <label>
                              Name for {s.name}
                              <input
                                maxLength={60}
                                value={spotNames[s.id] ?? ""}
                                placeholder={s.name}
                                onChange={(e) => {
                                  reset();
                                  rename({
                                    ...spotNames,
                                    [s.id]: e.target.value,
                                  });
                                }}
                              />
                            </label>
                            <label className="scan-confirm">
                              <input
                                type="checkbox"
                                checked={sheltered[s.id] ?? false}
                                onChange={(e) => {
                                  reset();
                                  setSheltered({
                                    ...sheltered,
                                    [s.id]: e.target.checked,
                                  });
                                }}
                              />{" "}
                              Rain shelter at {s.name}
                            </label>
                          </fieldset>
                        ))}
                      </details>
                    )}
                    <label>
                      Bring laundry in by (optional)
                      <input
                        type="datetime-local"
                        name="deadline"
                        defaultValue={deadline}
                        aria-describedby="deadline-hint"
                        onInput={(event) => {
                          reset();
                          setDeadline(event.currentTarget.value);
                        }}
                      />
                    </label>
                    <p id="deadline-hint">
                      Uses your device’s time zone. Only windows that end by
                      this time are considered.
                    </p>
                  </section>
                </div>
                <button type="button" onClick={() => map(!mapped)}>
                  {mapped ? "Hide map" : "Choose on map"}
                </button>
                {mapped && valid && (
                  <section className="mt-4">
                    <label>
                      Place a pin for
                      <select
                        value={target}
                        onChange={(e) => aim(e.target.value)}
                      >
                        <option value="">
                          Forecast location (resets spots)
                        </option>
                        {chosen.map((s) => (
                          <option value={s.id} key={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      Tap the map to place a pin. All spots share regional
                      weather. Pins alone cannot determine shadows.
                    </p>
                    <Suspense fallback="Loading map…">
                      <SpotMap
                        point={location}
                        shade={
                          mappedEvidence
                            ? {
                                point: pins[target] ?? location,
                                evidence: mappedEvidence,
                              }
                            : undefined
                        }
                        pins={Object.fromEntries(
                          chosen
                            .filter((s) => pins[s.id])
                            .map((s) => [s.name, pins[s.id]]),
                        )}
                        onPick={(p) => {
                          if (!target)
                            move("", [String(p.latitude), String(p.longitude)]);
                          else {
                            reset();
                            focus("");
                            setEvidence((current) => ({
                              ...current,
                              [target]: undefined,
                            }));
                            apply(
                              Object.fromEntries(
                                Object.entries(profiles).filter(
                                  ([id]) => id !== target,
                                ),
                              ),
                            );
                            pin({ ...pins, [target]: p });
                          }
                        }}
                      />
                    </Suspense>
                    {chosen.map((s) => (
                      <p key={s.id}>
                        {s.name} ·{" "}
                        {(pins[s.id] || location).latitude.toFixed(5)},{" "}
                        {(pins[s.id] || location).longitude.toFixed(5)}
                      </p>
                    ))}
                  </section>
                )}
                {!demo && valid && chosen.length > 0 && (
                  <details className="mt-4">
                    <summary>AutoShadow · Check nearby obstructions</summary>
                    <p>
                      Place the pin at your drying spot and check the height
                      above ground first. You can compare spots without
                      automatic shade data.
                    </p>
                    {chosen.map((s) => {
                      const point = pins[s.id] ?? location;
                      const height = Number(heights[s.id]);
                      const manual = profiles[s.id];
                      return (
                        <Geometry
                          key={JSON.stringify([
                            s.id,
                            point.latitude,
                            point.longitude,
                            heights[s.id],
                            manual?.profile_id,
                          ])}
                          name={s.name}
                          request={
                            heights[s.id] &&
                            height >= 0 &&
                            height <= 1000 &&
                            (!manual ||
                              manual.horizon.model_version ===
                                "horizon-skyscan-sparse-1")
                              ? {
                                  location: point,
                                  observer_height_m: height,
                                  geometry_source: "building",
                                  azimuth_resolution_deg: 5,
                                  terrain_radius_m: 150,
                                  obstruction_samples:
                                    manual?.horizon.model_version ===
                                    "horizon-skyscan-sparse-1"
                                      ? manual.horizon.samples
                                      : undefined,
                                }
                              : undefined
                          }
                          evidence={evidence[s.id]}
                          unavailable={
                            manual &&
                            manual.horizon.model_version !==
                              "horizon-skyscan-sparse-1"
                              ? "This saved SkyScan profile has interpolated angles. It will still be used in your forecast. A sparse SkyScan profile is needed to combine it with automatic shade."
                              : undefined
                          }
                          save={(updated) => {
                            reset();
                            setEvidence((current) => ({
                              ...current,
                              [s.id]: updated,
                            }));
                          }}
                        />
                      );
                    })}
                  </details>
                )}
                <details
                  className="mt-4"
                  onToggle={(e) => {
                    if (!e.currentTarget.open) focus("");
                  }}
                >
                  <summary>SkyScan · Calibrate a horizon</summary>
                  {chosen.map((s) => (
                    <div key={s.id}>
                      <button
                        className="my-2"
                        type="button"
                        onClick={() => {
                          reset();
                          focus(scanning === s.id ? "" : s.id);
                        }}
                      >
                        {scanning === s.id ? "Close" : "Calibrate"} {s.name}
                      </button>
                      {profiles[s.id] && (
                        <p>
                          Horizon applied. {profiles[s.id].warnings.join(" ")}{" "}
                          <button
                            type="button"
                            onClick={() => {
                              reset();
                              setEvidence((current) => ({
                                ...current,
                                [s.id]: undefined,
                              }));
                              apply(
                                Object.fromEntries(
                                  Object.entries(profiles).filter(
                                    ([id]) => id !== s.id,
                                  ),
                                ),
                              );
                            }}
                          >
                            Remove horizon
                          </button>
                        </p>
                      )}
                      {valid && scanning === s.id && (
                        <Suspense
                          fallback={<p role="status">Opening SkyScan…</p>}
                        >
                          <Scan
                            point={pins[s.id] || location}
                            save={(p) => {
                              reset();
                              setEvidence((current) => ({
                                ...current,
                                [s.id]: undefined,
                              }));
                              apply((current) => ({ ...current, [s.id]: p }));
                              focus("");
                            }}
                          />
                        </Suspense>
                      )}
                    </div>
                  ))}
                </details>
                {error && <p role="alert">{error}</p>}
                <div className="actions">
                  {busy ? (
                    <>
                      <span role="status">{busy}</span>
                      <button type="button" onClick={reset}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <p>
                        {ids.length
                          ? ids.length +
                            " selected · Check the default heights before planning."
                          : "Select a drying spot."}
                      </p>
                      <button
                        disabled={
                          !ids.length ||
                          !valid ||
                          chosen.some((s) => !heights[s.id])
                        }
                        className="primary"
                      >
                        Find drying window <ArrowRight />
                      </button>
                    </>
                  )}
                </div>
              </form>
            )}
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
