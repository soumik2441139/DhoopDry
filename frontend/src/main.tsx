import { lazy, Suspense } from "react";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Results, Method } from "./Results";
import { DryingDashboard, DryingDetails } from "./DryingDashboard";
import { Geometry } from "./Geometry";
import { Advisor } from "./Advisor";
import { SpotGeometry } from "./SpotGeometry";
import { SavedSpots, type SpotPreset } from "./SavedSpots";
import { StitchOnboarding, StitchProcessing, StitchSplash } from "./StitchJourney";
import { mapAvailable } from "./services/mapConfig";
import {
  forecastSection,
  MobileHeader,
  MobileNavigation,
  useSection,
  type Section,
} from "./MobileShell";
const SpotMap = lazy(() => import("./Map"));
const Scan = lazy(() =>
  import("./Scan").then((module) => ({ default: module.Scan })),
);
const HorizonReview = lazy(() =>
  import("./Scan").then((module) => ({ default: module.HorizonReview })),
);
import { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  LocateFixed,
  MapPin,
  House,
  Building2,
  Trees,
  Check,
  ArrowRight,
  SlidersHorizontal,
  ScanLine,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "@fontsource-variable/inter";
import "@fontsource/fira-code/latin-500.css";
import "./style.css";
import "./mobile.css";
import { demo, plan, message, type S, type Point } from "./services/api";
import { locateCurrent, type LocationFix } from "./services/location";
import { playFeedback } from "./services/feedback";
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
  const [section, go] = useSection();
  const method = section === "evidence";
  const returnSection = useRef<Section>("welcome");
  const main = useRef<HTMLElement>(null);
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
    [mapped, map] = useState(false);
  const [profiles, apply] = useState<Record<string, S["SkyScanProfile"]>>({}),
    [scanning, focus] = useState("");
  const [reviewing, setReviewing] = useState("");
  const [deadline, setDeadline] = useState("");
  const [advisorEnabled, setAdvisorEnabled] = useState(false);
  const [configuring, selectConfiguring] = useState("roof");
  const [orientations, setOrientations] = useState<Record<string, number | undefined>>({});
  const [spotNames, rename] = useState<Record<string, string>>({});
  const [sheltered, setSheltered] = useState<Record<string, boolean>>({});
  const [evidence, setEvidence] = useState<
    Record<string, S["HorizonEvidence"] | undefined>
  >({});
  const [invalidated, setInvalidated] = useState<Record<string, boolean>>({});
  const [positionFix, setPositionFix] = useState<LocationFix>();
  const active = useRef<AbortController | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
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
  useEffect(() => {
    if (Capacitor.getPlatform() !== "android") return;
    const listener = NativeApp.addListener("backButton", ({ canGoBack }) => {
      if (busyRef.current) {
        active.current?.abort();
        fail("");
        status("");
      } else if (canGoBack) {
        window.history.back();
      } else {
        void NativeApp.exitApp();
      }
    });
    void listener.catch(() => {});
    return () => {
      void listener.then((handle) => handle.remove()).catch(() => {});
    };
  }, []);
  function move(name: string, p: string[]) {
    reset();
    apply({});
    setEvidence({});
    setInvalidated({});
    focus("");
    pin({});
    aim("");
    citySet(name);
    setCoords(p);
    setPositionFix(undefined);
  }
  function invalidateSpot(id: string) {
    if (evidence[id] || profiles[id])
      setInvalidated((current) => ({ ...current, [id]: true }));
    setEvidence((current) => ({ ...current, [id]: undefined }));
    apply((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([spotId]) => spotId !== id),
      ),
    );
  }
  async function locate() {
    reset();
    const c = (active.current = new AbortController());
    status("Locating…");
    try {
      const fix = await locateCurrent();
      if (c.signal.aborted) return;
      move("", [fix.latitude, fix.longitude].map((n) => n.toFixed(6)));
      setPositionFix(fix);
      playFeedback("gps");
    } catch (error) {
      if (!c.signal.aborted) {
        status("");
        fail(message(error));
      }
    }
  }
  useEffect(() => {
    const tap = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      const control = event.composedPath().find((element) =>
        (element instanceof HTMLButtonElement && !element.disabled) ||
        (element instanceof HTMLAnchorElement && element.hasAttribute("href")) ||
        (element instanceof HTMLInputElement && element.type === "checkbox" && !element.disabled),
      );
      if (control) playFeedback(control instanceof HTMLInputElement ? "toggle" : "tap");
    };
    document.addEventListener("click", tap);
    return () => document.removeEventListener("click", tap);
  }, []);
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
  const configured = chosen.find((s) => s.id === configuring) ?? chosen[0];
  const preset: SpotPreset | undefined = configured && heights[configured.id]?.trim() &&
    Number(heights[configured.id]) >= 0 && Number(heights[configured.id]) <= 1000 ? {
      type: configured.id,
      name: spotNames[configured.id]?.trim() || configured.name,
      height: heights[configured.id],
      orientation: orientations[configured.id],
      sheltered: sheltered[configured.id] ?? false,
    } : undefined;
  const scanSpot = chosen.find((spot) => spot.id === scanning);
  const reviewedProfile = profiles[reviewing];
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
            orientation_deg: orientations[s.id],
            overhead_obstruction: sheltered[s.id] ? "rain shelter" : undefined,
            horizon_profile: evidence[s.id]?.profile.samples.length
              ? evidence[s.id]?.profile
              : undefined,
            horizon_profile_id: evidence[s.id]?.profile.samples.length
              ? undefined
              : profiles[s.id]?.profile_id,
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
        { advisor: advisorEnabled },
      );
      if (!data?.comparison || !data.weather?.hours || !data.spots?.length)
        throw Error("Incomplete forecast. Try again.");
      if (!c.signal.aborted) {
        show(data);
        playFeedback("analysis");
        go("recommendation");
      }
    } catch (e) {
      if (!c.signal.aborted) {
        playFeedback("error");
        fail(message(e));
      }
    } finally {
      if (!c.signal.aborted) status("");
    }
  }
  const viewingForecast = Boolean(result && forecastSection(section));
  const processing = Boolean(busy && busy !== "Locating…");
  const previousSection = useRef(section);
  function captureHorizon(spotId: string) {
    return (
      <Suspense fallback={<p role="status">Opening SkyScan…</p>}>
        <Scan
          point={pins[spotId] || location}
          profile={profiles[spotId]}
          save={(profile) => {
            reset();
            setEvidence((current) => ({ ...current, [spotId]: undefined }));
            apply((current) => ({ ...current, [spotId]: profile }));
            focus("");
            if (section === "skyscan") go("shade");
          }}
        />
      </Suspense>
    );
  }
  useEffect(() => {
    if (result && section === "recommendation")
      document.querySelector<HTMLElement>("#recommendation h1")?.focus();
    if (section !== "skyscan" && (section !== "shade" || previousSection.current === "skyscan")) {
      focus("");
    }
    previousSection.current = section;
  }, [result, section]);
  useEffect(() => {
    if (window.matchMedia("(max-width: 780px)").matches &&
        window.location.hash !== "#spot-map") {
      window.scrollTo(0, 0);
    }
  }, [section]);
  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <MobileHeader
        section={section}
        method={method}
        onMethod={() => {
          if (method) go(returnSection.current);
          else {
            returnSection.current = section;
            go("evidence");
          }
        }}
      />
      <main
        className="wrap app-main"
        data-screen={processing && !method ? "processing" : section}
        id="main-content"
        tabIndex={-1}
        ref={main}
      >
        {demo && (
          <p role="alert">
            Synthetic development example · Fixed rooftop and balcony results,
            unrelated to your inputs
          </p>
        )}
        {method && <Method data={result} />}
        {section === "splash" && <StitchSplash />}
        {section === "saved" && (
          <SavedSpots configured={preset} restore={(spot) => {
            reset();
            invalidateSpot(spot.type);
            pin((current) => Object.fromEntries(
              Object.entries(current).filter(([id]) => id !== spot.type),
            ));
            select((current) => current.includes(spot.type) ? current : [...current, spot.type]);
            rename((current) => ({ ...current, [spot.type]: spot.name }));
            setHeight((current) => ({ ...current, [spot.type]: spot.height }));
            setOrientations((current) => ({ ...current, [spot.type]: spot.orientation }));
            setSheltered((current) => ({ ...current, [spot.type]: spot.sheltered }));
            selectConfiguring(spot.type);
            go("spots");
          }} />
        )}
        {result && (
          <div hidden={!viewingForecast}>
            {section === "details"
              ? <DryingDetails result={result} names={names} />
              : <DryingDashboard result={result} names={names} />}
            <Results
              data={result}
              names={names}
              evidence={evidence}
              edit={() => go("spots")}
              sunlight={section === "sunlight"}
            />
            {section === "advisor" && <Advisor result={result} />}
          </div>
        )}
        {!method && !viewingForecast && section !== "splash" && section !== "saved" && (
          <>
            <section className="hero welcome-card" id="welcome">
              <StitchOnboarding />
              <div className="welcome-content">
                <small>Winter laundry planner</small>
                <h1 tabIndex={-1}>
                  Same weather.
                  <br />
                  Different sunlight.
                </h1>
                <p>
                  Compare drying spots and find the best time to hang your
                  laundry using local weather and available shade information.
                </p>
                <a className="action-link" href="#location">
                  Plan a drying window{" "}
                  <ArrowRight size={18} aria-hidden="true" />
                </a>
              </div>
              <div className="welcome-illustration" aria-hidden="true" />
            </section>
            <form
              className="planner"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  String(new FormData(e.currentTarget).get("deadline") ?? ""),
                );
              }}
            >
              <div className="planner-grid" data-planner-panels>
                <section
                  className="panel"
                  id="location"
                  aria-labelledby="location-title"
                >
                  <h2 id="location-title">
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
                    <button
                      type="button"
                      className="locate-button"
                      onClick={locate}
                    >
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
                  {mapAvailable ? (
                    <button
                      type="button"
                      className="map-toggle"
                      onClick={() => map(!mapped)}
                      aria-expanded={mapped}
                      aria-controls={mapped && valid ? "spot-map" : undefined}
                    >
                      <MapPin size={18} aria-hidden="true" />
                      {mapped ? "Hide map" : "Choose on map"}
                    </button>
                  ) : (
                    <p>Map not available in this build. Choose a city or select Coordinates for a precise location.</p>
                  )}
                  {positionFix && Number.isFinite(positionFix.accuracyMeters) && (
                    <p>
                      {positionFix.source === "android-approximate-permission" ? "Approximate device location" : "Device location"}
                      {" · estimated accuracy "}{Math.round(positionFix.accuracyMeters)} m.
                      {positionFix.accuracyMeters > 100 && " Adjust the pin or enter coordinates to refine the location."}
                    </p>
                  )}
                  {mapAvailable && mapped && (
                    <a href="#spot-map" className="inline-link">
                      Go to map and pins
                    </a>
                  )}
                  {valid && (
                    <a className="action-link stitch-screen-next" href="#spots">
                      Continue to spots <ArrowRight aria-hidden="true" />
                    </a>
                  )}
                </section>
                <section
                  className="panel"
                  id="spots"
                  aria-labelledby="spots-title"
                >
                  <h2 id="spots-title">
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
                          if (ids.includes(s.id)) invalidateSpot(s.id);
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
                  {configured && (
                    <SpotGeometry
                      spots={chosen}
                      spotId={configured.id}
                      selectSpot={selectConfiguring}
                      orientation={orientations[configured.id]}
                      selectOrientation={(degrees) => {
                        reset();
                        setOrientations({ ...orientations, [configured.id]: degrees });
                      }}
                      height={heights[configured.id]}
                      selectHeight={(metres) => {
                        reset();
                        invalidateSpot(configured.id);
                        setHeight({ ...heights, [configured.id]: metres });
                      }}
                    />
                  )}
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
                              invalidateSpot(s.id);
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
                        A shelter changes the rain estimate. Measure the horizon
                        with SkyScan to account for a roof that also blocks
                        sunlight.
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
                    Uses your device time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
                    Only windows that end by this time are considered.
                  </p>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={advisorEnabled} onChange={(event) => setAdvisorEnabled(event.target.checked)} />
                    Enable Advisor explanations for this forecast
                  </label>
                  <a className="inline-link" href="#saved">Saved spot settings</a>
                </section>
              </div>
              {mapAvailable && mapped && valid && (
                <section className="panel map-panel" id="spot-map">
                  <h2>
                    <MapPin aria-hidden="true" /> Confirm your map pins
                  </h2>
                  <label>
                    Place a pin for
                    <select
                      value={target}
                      onChange={(e) => aim(e.target.value)}
                    >
                      <option value="">Forecast location (resets spots)</option>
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
                      activePin={
                        chosen.find((spot) => spot.id === target)?.name
                      }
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
                        playFeedback("pin");
                        if (!target)
                          move("", [String(p.latitude), String(p.longitude)]);
                        else {
                          reset();
                          focus("");
                          invalidateSpot(target);
                          pin({ ...pins, [target]: p });
                        }
                      }}
                    />
                  </Suspense>
                  {chosen.map((s) => (
                    <p key={s.id}>
                      {s.name} · {(pins[s.id] || location).latitude.toFixed(5)},{" "}
                      {(pins[s.id] || location).longitude.toFixed(5)}
                    </p>
                  ))}
                </section>
              )}
              <section
                className="panel shade-panel"
                id="shade"
                aria-labelledby="shade-title"
              >
                <h2 id="shade-title">
                  <ScanLine aria-hidden="true" /> Shade assessment
                </h2>
                <p>
                  Check nearby obstructions or measure the skyline where you
                  hang your laundry. You can also continue using weather
                  estimates.
                </p>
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
                          invalidated={invalidated[s.id]}
                          unavailable={
                            manual &&
                            manual.horizon.model_version !==
                              "horizon-skyscan-sparse-1"
                              ? "This saved SkyScan profile has interpolated angles. It will still be used in your forecast. A sparse SkyScan profile is needed to combine it with automatic shade."
                              : undefined
                          }
                          save={(updated) => {
                            reset();
                            setInvalidated((current) => ({
                              ...current,
                              [s.id]: false,
                            }));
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
                    <div key={s.id} className="scan-spot">
                      <button
                        className="my-2"
                        type="button"
                        onClick={() => {
                          reset();
                          if (scanning === s.id) focus("");
                          else {
                            focus(s.id);
                            go(window.matchMedia("(max-width: 780px)").matches ? "skyscan" : "shade");
                          }
                        }}
                      >
                        {scanning === s.id ? "Close" : "Calibrate"} {s.name}
                      </button>
                      {profiles[s.id] && (
                        <div className="saved-horizon">
                          <p>
                            Horizon applied. {profiles[s.id].warnings.join(" ")}
                          </p>
                          <details>
                            <summary onClick={(event) => {
                              if (!window.matchMedia("(max-width: 780px)").matches) return;
                              event.preventDefault();
                              setReviewing(s.id);
                              go("horizon");
                            }}>
                              Review {s.name.toLowerCase()} horizon
                            </summary>
                            <Suspense
                              fallback={<p>Opening the saved horizon…</p>}
                            >
                              <HorizonReview
                                key={profiles[s.id].profile_id}
                                profile={profiles[s.id]}
                              />
                            </Suspense>
                          </details>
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
                        </div>
                      )}
                      {valid && scanning === s.id && section === "shade" && (
                        <div className="stitch-inline-capture">{captureHorizon(s.id)}</div>
                      )}
                    </div>
                  ))}
                </details>
              </section>
              {section === "skyscan" && (
                <section id="skyscan" className="panel stitch-capture">
                  <a className="inline-link" href="#shade">Back to shade assessment</a>
                  <h1>SkyScan</h1>
                  {valid && scanSpot ? captureHorizon(scanSpot.id) : <p>Choose a spot from Shade to start SkyScan.</p>}
                </section>
              )}
              {section === "horizon" && (
                <section id="horizon" className="panel stitch-profile">
                  <a className="inline-link" href="#shade">Back to shade assessment</a>
                  <h1>Horizon profile</h1>
                  {reviewedProfile ? (
                    <Suspense fallback={<p>Opening the saved horizon…</p>}>
                      <HorizonReview key={reviewedProfile.profile_id} profile={reviewedProfile} />
                    </Suspense>
                  ) : <p>Apply a SkyScan profile before opening its review.</p>}
                </section>
              )}
              {error && <p role="alert">{error}</p>}
              <div
                className="actions panel analysis-actions"
                id="analysis-actions"
              >
                {busy ? (
                  <>
                    {processing && <StitchProcessing spotCount={chosen.length} />}
                    <span role="status">{busy}</span>
                    {busy !== "Locating…" && (
                      <div className="analysis-progress" aria-hidden="true">
                        <i />
                      </div>
                    )}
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
          </>
        )}
      </main>
      <MobileNavigation section={section} result={Boolean(result)} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
