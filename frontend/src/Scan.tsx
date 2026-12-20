import { useState, useRef, useEffect, useCallback } from "react";
import { Camera, Compass, ScanLine } from "lucide-react";
import { provenanceLabel } from "./provenance-label";
import { message, scan, type S, type Point } from "./services/api";
import { hasNativeOrientation, readNativeOrientation, skylineCandidate } from "./services/skyScan";
import { playFeedback } from "./services/feedback";
const cardinal = [
  { label: "North", short: "N", angle: 0 },
  { label: "East", short: "E", angle: 90 },
  { label: "South", short: "S", angle: 180 },
  { label: "West", short: "W", angle: 270 },
];
const roughUncertainty = 10;
const staleAfterMs = 1500;
type Reading = { heading: number | null; pitch: number | null };
const emptyReading: Reading = { heading: null, pitch: null };

function Guide({
  onCapture,
  point,
}: {
  onCapture: (azimuth: number, elevation: number) => void;
  point: Point;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [note, set] = useState(""),
    [reading, read] = useState<Reading>(emptyReading),
    [preview, show] = useState(false);
  const live = useRef(true);
  const [starting, setStarting] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const removeTrackListener = useRef<(() => void) | null>(null);
  const stopNative = useRef<(() => Promise<void>) | null>(null);
  const [edgeHint, setEdgeHint] = useState("");
  const generation = useRef(0);
  const previous = useRef<{
    heading: number;
    pitch: number;
    time: number;
  } | null>(null);
  const expiration = useRef<number | undefined>(undefined);
  const clearReading = useCallback(() => {
    window.clearTimeout(expiration.current);
    previous.current = null;
    read(emptyReading);
  }, []);
  const updatePose = useCallback((heading: number, pitch: number) => {
    const time = performance.now();
    const last = previous.current;
    previous.current = { heading, pitch, time };
    const headingChange = last
      ? Math.abs(((heading - last.heading + 540) % 360) - 180)
      : Infinity;
    read(
      last && time - last.time <= staleAfterMs && headingChange <= 8 &&
        Math.abs(pitch - last.pitch) <= 5 ? { heading, pitch } : emptyReading,
    );
    window.clearTimeout(expiration.current);
    expiration.current = window.setTimeout(clearReading, staleAfterMs);
  }, [clearReading]);
  const orientation = useCallback(
    (e: DeviceOrientationEvent) => {
      // Project the rear camera's negative device z axis using the W3C Z-X-Y
      // rotation into east, north and up. Capture remains limited to upright portrait.
      const portrait =
        (window.screen.orientation?.angle ?? 0) === 0 &&
        window.matchMedia("(orientation: portrait)").matches;
      if (
        !portrait ||
        e.beta == null ||
        e.gamma == null ||
        !Number.isFinite(e.beta) ||
        !Number.isFinite(e.gamma) ||
        e.beta < 0 ||
        e.beta > 180 ||
        Math.abs(e.gamma) >= 25
      )
        return clearReading();
      const radians = Math.PI / 180;
      const beta = e.beta * radians;
      const gamma = e.gamma * radians;
      const north = Math.sin(beta) * Math.cos(gamma);
      const east = -Math.sin(gamma);
      if (Math.hypot(north, east) < 0.15) return clearReading();
      const compass = (
        e as DeviceOrientationEvent & { webkitCompassHeading?: number }
      ).webkitCompassHeading;
      const base =
        compass != null &&
        Number.isFinite(compass) &&
        compass >= 0 &&
        compass <= 360
          ? compass
          : e.absolute && e.alpha != null && Number.isFinite(e.alpha)
            ? -e.alpha
            : null;
      if (base == null) return clearReading();
      const heading = (base + Math.atan2(east, north) / radians + 360) % 360;
      const pitch = Math.asin(-Math.cos(beta) * Math.cos(gamma)) / radians;
      updatePose(heading, pitch);
    },
    [clearReading, updatePose],
  );
  const stop = useCallback(() => {
    generation.current++;
    void stopNative.current?.();
    stopNative.current = null;
    removeTrackListener.current?.();
    removeTrackListener.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    window.removeEventListener("deviceorientation", orientation);
    window.removeEventListener("deviceorientationabsolute", orientation);
    window.clearTimeout(expiration.current);
  }, [orientation]);
  useEffect(() => {
    live.current = true;
    const hide = () => {
      if (document.hidden) {
        stop();
        show(false);
        setStarting(false);
        clearReading();
      }
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("resize", clearReading);
    window.screen.orientation?.addEventListener("change", clearReading);
    return () => {
      live.current = false;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("resize", clearReading);
      window.screen.orientation?.removeEventListener("change", clearReading);
      stop();
    };
  }, [stop, clearReading]);
  useEffect(() => {
    if (!preview) return;
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 64;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    let centred = false;
    const timer = window.setInterval(() => {
      const frame = video.current;
      if (!frame || frame.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !frame.videoWidth) return;
      context.drawImage(frame, 0, 0, canvas.width, canvas.height);
      const target = skylineCandidate(context.getImageData(0, 0, canvas.width, canvas.height));
      const nearCentre = target != null && Math.abs(target.y - 0.5) <= 0.08;
      if (nearCentre && !centred) playFeedback("scan-target");
      centred = nearCentre;
      setEdgeHint(target
        ? nearCentre ? "Possible skyline edge near the crosshair. Inspect it before capture."
          : target.y < 0.5 ? "Possible edge above the crosshair." : "Possible edge below the crosshair."
        : "");
    }, 250);
    return () => window.clearInterval(timer);
  }, [preview]);
  async function start() {
    setStarting(true);
    setEdgeHint("");
    clearReading();
    const attempt = ++generation.current;
    set("");
    try {
      const sensor =
        window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
          requestPermission?: () => Promise<string>;
        };
      if (
        !sensor ||
        (sensor.requestPermission &&
          (await sensor.requestPermission()) !== "granted")
      )
        throw Error();
      if (!live.current || attempt !== generation.current || document.hidden) {
        return;
      }
      window.addEventListener("deviceorientation", orientation);
      window.addEventListener("deviceorientationabsolute", orientation);
    } catch {
      if (live.current && attempt === generation.current)
        set("Compass unavailable. Use manual bearings.");
    }
    if (!live.current || attempt !== generation.current || document.hidden)
      return;
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error("Camera unavailable");
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      if (
        !live.current ||
        attempt !== generation.current ||
        document.hidden ||
        !video.current
      ) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const track = media.getVideoTracks()[0];
      const handleCameraEnded = () => {
        if (stream.current !== media) return;
        stop();
        show(false);
        setStarting(false);
        clearReading();
        set(
          "Camera stopped. Restart the preview or enter measurements manually.",
        );
      };
      if (!track || track.readyState === "ended") {
        handleCameraEnded();
        return;
      }
      track.addEventListener("ended", handleCameraEnded, { once: true });
      removeTrackListener.current = () =>
        track.removeEventListener("ended", handleCameraEnded);
      video.current.srcObject = media;
      show(true);
      if (hasNativeOrientation()) {
        try {
          const unsubscribe = await readNativeOrientation(point, (pose) => {
            if (live.current && attempt === generation.current &&
                (window.screen.orientation?.angle ?? 0) === 0) {
              if (pose.headingAccuracy != null && pose.headingAccuracy > roughUncertainty) clearReading();
              else updatePose(pose.heading, pose.pitch);
            }
          });
          if (live.current && attempt === generation.current) {
            stopNative.current = unsubscribe;
            window.removeEventListener("deviceorientation", orientation);
            window.removeEventListener("deviceorientationabsolute", orientation);
            clearReading();
          } else {
            await unsubscribe();
          }
        } catch {
          // Keep the existing WebView orientation or manual control available.
        }
      }
    } catch {
      if (live.current && attempt === generation.current) {
        stop();
        setStarting(false);
        set(
          (old) => old + " Preview unavailable. Enter measurements manually.",
        );
      }
    } finally {
      if (live.current && attempt === generation.current) setStarting(false);
    }
  }
  return (
    <div className="scan-camera-card">
      <button
        type="button"
        disabled={starting}
        onClick={
          preview
            ? () => {
                stop();
                show(false);
                clearReading();
              }
            : start
        }
      >
        <Camera size={19} aria-hidden="true" />
        {starting
          ? "Opening sensors…"
          : preview
            ? "Stop preview"
            : "Camera & compass"}
      </button>
      <div className="scan-preview" hidden={!preview}>
        <video autoPlay playsInline muted ref={video} />
        <span className="scan-crosshair" aria-hidden="true" />
        <div className="scan-readout" aria-live="off">
          <span>
            Heading:{" "}
            {reading.heading == null
              ? "unavailable"
              : `${Math.round(reading.heading)}° approx.`}
          </span>
          <span>
            Elevation:{" "}
            {reading.pitch == null
              ? "unavailable"
              : `${Math.round(reading.pitch)}° approx.`}
          </span>
        </div>
      </div>
      {preview && (
        <div className="capture-actions">
          <p>
            {reading.heading == null || reading.pitch == null
              ? "Hold upright and still for a recent compass reading, or enter angles below."
              : "Reading ready to review"}
            {edgeHint && (" " + edgeHint)}
          </p>
          <button
            className="capture-button"
            type="button"
            disabled={reading.heading == null || reading.pitch == null}
            onClick={() => {
              if (
                reading.heading != null &&
                reading.pitch != null &&
                previous.current &&
                performance.now() - previous.current.time < staleAfterMs
              ) {
                playFeedback("capture");
                onCapture(reading.heading, reading.pitch);
              }
            }}
          >
            <ScanLine size={22} aria-hidden="true" />
            Use approximate reading
          </button>
        </div>
      )}
      <p>
        {note} The camera helps you aim. Hold your phone upright in portrait and
        align the crosshair with the obstruction’s top edge. Sensor readings may
        be inaccurate near metal or without compass calibration. Check true
        north and the angle before saving. Camera stays on this device.
      </p>
    </div>
  );
}
export function Scan({
  point,
  profile,
  save,
}: {
  point: Point;
  profile?: S["SkyScanProfile"];
  save: (profile: S["SkyScanProfile"]) => void;
}) {
  const existing =
    profile?.horizon.model_version === "horizon-skyscan-sparse-1"
      ? profile.horizon.samples
      : undefined;
  const priorUncertainty = existing?.reduce<number | undefined>(
    (lowest, sample) => {
      if (sample.uncertainty_deg == null) return lowest;
      return Math.min(lowest ?? sample.uncertainty_deg, sample.uncertainty_deg);
    },
    undefined,
  );
  const [samples, update] = useState<S["ObstructionSample"][]>(
    () => existing ?? [],
  );
  const [editing, setEditing] = useState<number>();
  const [az, a] = useState("0"),
    [el, b] = useState(""),
    [unc, u] = useState(
      priorUncertainty == null ? "" : String(priorUncertainty),
    ),
    [rough, setRough] = useState(priorUncertainty == null),
    [error, fail] = useState(""),
    [busy, set] = useState(false);
  const [sensorDraft, markSensorDraft] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [sensorBearings, setSensorBearings] = useState<number[]>([]);
  const [undo, setUndo] = useState<{
    samples: typeof samples;
    bearings: number[];
  }>();
  const ctrl = useRef(new AbortController());
  useEffect(() => () => ctrl.current.abort(), []);
  const direction = cardinal.find((item) => String(item.angle) === az);
  const replacing = samples.some(
    (sample) => sample.azimuth_deg === +az && sample.azimuth_deg !== editing,
  );
  function remember() {
    setUndo({ samples, bearings: sensorBearings });
  }
  function discardDraft() {
    setEditing(undefined);
    markSensorDraft(false);
    confirm(false);
    b("");
  }
  const canSave =
    az !== "" &&
    el !== "" &&
    +az >= 0 &&
    +az < 360 &&
    Math.abs(+el) <= 90 &&
    (samples.length < 72 ||
      editing !== undefined ||
      samples.some((item) => item.azimuth_deg === +az));
  const blocked =
    editing !== undefined || sensorDraft || el !== ""
      ? "Save the current direction first."
      : samples.length < 3
        ? `Save at least three directions to apply the horizon (${samples.length} saved).`
        : !rough && (unc === "" || !Number.isFinite(+unc) || +unc < 0)
          ? "Enter your uncertainty in degrees or select Rough estimate."
          : "";
  async function submit() {
    set(true);
    fail("");
    try {
      // Edits create new samples. Only untouched or restored samples retain
      // their identity from the saved profile, even at the same bearing.
      const reusesSavedSamples = samples.some((sample) =>
        existing?.includes(sample),
      );
      const profile = await scan(
        {
          location: point,
          samples,
          measurement_uncertainty_deg: rough ? roughUncertainty : +unc,
          orientation_calibration: reusesSavedSamples
            ? "Includes saved user-supplied skyline samples; any new readings were reviewed against local reference"
            : sensorBearings.length > 0
              ? "Approximate portrait device orientation; user reviewed bearing and angle against local reference"
              : "Manual true-north bearing and skyline elevation entered by user",
        },
        ctrl.current.signal,
      );
      if (!ctrl.current.signal.aborted) {
        playFeedback("horizon-saved");
        save(profile);
      }
    } catch (e) {
      if (!ctrl.current.signal.aborted) fail(message(e));
    } finally {
      if (!ctrl.current.signal.aborted) set(false);
    }
  }
  return (
    <fieldset disabled={busy} className="scan-workspace">
      <legend>
        <Compass size={20} aria-hidden="true" /> Measure the skyline
      </legend>
      {profile && !existing && (
        <p>
          This older profile contains interpolated angles. Make a new scan to
          replace it.
        </p>
      )}
      <p>
        Stand where the clothes will hang. Face north, east, south and west in
        turn. In each direction, estimate the angle from eye level to the top of
        the roof, tree or wall blocking the sky. Enter 0° for a clear, level
        horizon.
      </p>
      <figure className="skyline-guide">
        <div className="skyline-guide-picture" aria-hidden="true">
          <span className="skyline-guide-level">Eye level</span>
          <span className="skyline-guide-angle">Angle to measure</span>
          <span className="skyline-guide-roof">Roof</span>
        </div>
        <figcaption>
          Measure how far above eye level the skyline appears.
        </figcaption>
      </figure>
      <Guide
        point={point}
        onCapture={(heading, pitch) => {
          a(String((Math.round(heading) + 360) % 360));
          b(String(Math.round(pitch)));
          setEditing(undefined);
          markSensorDraft(true);
          confirm(false);
        }}
      />
      {sensorDraft && (
        <label className="scan-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => confirm(e.target.checked)}
          />{" "}
          I checked the suggested bearing against true north and corrected the
          skyline angle below.
        </label>
      )}
      <div
        className="flex flex-wrap gap-2"
        aria-label="SkyScan directions"
        role="group"
      >
        {cardinal.map((item) => {
          const saved = samples.find(
            (sample) => sample.azimuth_deg === item.angle,
          );
          return (
            <button
              key={item.angle}
              type="button"
              aria-pressed={direction === item}
              aria-label={`${item.label}${saved ? `, saved ${saved.elevation_deg} degrees` : ""}`}
              onClick={() => {
                a(String(item.angle));
                b(saved ? String(saved.elevation_deg) : "");
                setEditing(saved?.azimuth_deg);
                markSensorDraft(
                  saved !== undefined &&
                    sensorBearings.includes(saved.azimuth_deg),
                );
                confirm(false);
              }}
            >
              {item.short}
              {saved && ` · ${saved.elevation_deg}°`}
            </button>
          );
        })}
      </div>
      <p>
        {direction
          ? `Facing ${direction.label.toLowerCase()} (${az}°)`
          : `Custom direction (${az}°)`}
      </p>
      <div className="flex gap-2">
        <label>
          Direction °
          <input
            type="number"
            step="any"
            value={az}
            onChange={(e) => a(e.target.value)}
          />
        </label>
        <label>
          Elevation °
          <input
            type="number"
            step="any"
            value={el}
            onChange={(e) => b(e.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        disabled={!canSave || (sensorDraft && !confirmed)}
        onClick={() => {
          remember();
          update([
            ...samples.filter(
              (s) => s.azimuth_deg !== +az && s.azimuth_deg !== editing,
            ),
            { azimuth_deg: +az, elevation_deg: +el },
          ]);
          setSensorBearings((current) => [
            ...current.filter(
              (bearing) => bearing !== +az && bearing !== editing,
            ),
            ...(sensorDraft ? [+az] : []),
          ]);
          discardDraft();
          a(String((+az + 90) % 360));
        }}
      >
        {replacing
          ? "Replace saved direction"
          : editing === undefined
            ? "Save direction"
            : "Save correction"}
      </button>
      {samples.length > 0 && (
        <>
          <svg
            className="scan-compass"
            viewBox="0 0 120 120"
            role="img"
            aria-label="Compass showing saved measurement bearings as dots"
          >
            <circle
              cx="60"
              cy="60"
              r="40"
              fill="none"
              stroke="currentColor"
              opacity="0.4"
            />
            <text x="60" y="13">
              N
            </text>
            <text x="109" y="64">
              E
            </text>
            <text x="60" y="115">
              S
            </text>
            <text x="11" y="64">
              W
            </text>
            {samples.map((sample) => {
              const angle = (sample.azimuth_deg * Math.PI) / 180;
              return (
                <circle
                  key={sample.azimuth_deg}
                  cx={60 + 40 * Math.sin(angle)}
                  cy={60 - 40 * Math.cos(angle)}
                  r={sample.azimuth_deg === editing ? 5 : 3}
                  fill="#21665c"
                />
              );
            })}
          </svg>
          <p>
            Recorded directions:{" "}
            {samples.map((s) => `${s.azimuth_deg}°`).join(", ")}. Other
            directions have not been measured. Select a sample to edit or
            discard it.
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-2 my-3">
        {samples.map((s) => (
          <div key={s.azimuth_deg} className="scan-sample">
            <button
              type="button"
              onClick={() => {
                a(String(s.azimuth_deg));
                b(String(s.elevation_deg));
                setEditing(s.azimuth_deg);
                markSensorDraft(sensorBearings.includes(s.azimuth_deg));
                confirm(false);
              }}
            >
              {s.azimuth_deg}° → {s.elevation_deg}° · Edit
            </button>
            <button
              type="button"
              aria-label={`Discard ${s.azimuth_deg}° measurement`}
              onClick={() => {
                remember();
                update((current) =>
                  current.filter((item) => item.azimuth_deg !== s.azimuth_deg),
                );
                setSensorBearings((current) =>
                  current.filter((bearing) => bearing !== s.azimuth_deg),
                );
                if (editing === s.azimuth_deg) {
                  discardDraft();
                }
              }}
            >
              Discard
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {undo && (
          <button
            type="button"
            onClick={() => {
              update(undo.samples);
              setSensorBearings(undo.bearings);
              setUndo(undefined);
              discardDraft();
            }}
          >
            Undo last measurement change
          </button>
        )}
        {samples.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (!window.confirm("Clear all saved directions in this scan?"))
                return;
              remember();
              update([]);
              setSensorBearings([]);
              discardDraft();
              a("0");
            }}
          >
            Clear scan
          </button>
        )}
      </div>
      <label>
        How closely did you estimate?
        <select
          value={rough ? "rough" : "known"}
          onChange={(e) => setRough(e.target.value === "rough")}
        >
          <option value="rough">Rough estimate</option>
          <option value="known">I know my measurement uncertainty</option>
        </select>
      </label>
      {rough ? (
        <p>Rough estimates are marked with ±{roughUncertainty}° uncertainty.</p>
      ) : (
        <label>
          Measurement uncertainty (± degrees)
          <input
            type="number"
            step="any"
            min="0"
            value={unc}
            onChange={(e) => u(e.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        className="my-3"
        aria-describedby={blocked ? "skyscan-apply-hint" : undefined}
        disabled={Boolean(blocked)}
        onClick={submit}
      >
        {busy ? "Submitting…" : "Apply horizon"}
      </button>
      {blocked && (
        <p id="skyscan-apply-hint" aria-live="polite">
          {blocked}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

export function HorizonReview({ profile }: { profile: S["SkyScanProfile"] }) {
  const { horizon } = profile;
  const sparse = horizon.model_version === "horizon-skyscan-sparse-1";
  const [selected, select] = useState("");
  const sample =
    horizon.samples.find((item) => String(item.azimuth_deg) === selected) ??
    horizon.samples[0];
  return (
    <div className="horizon-review">
      <svg
        className="profile-compass"
        viewBox="0 0 150 150"
        role="img"
        aria-label={
          sparse
            ? "Compass showing the bearings recorded in SkyScan."
            : "Compass of interpolated profile directions."
        }
      >
        <circle
          cx="75"
          cy="75"
          r="50"
          fill="none"
          stroke="currentColor"
          opacity=".5"
        />
        <circle
          cx="75"
          cy="75"
          r="30"
          fill="none"
          stroke="currentColor"
          opacity=".3"
        />
        <path d="M25 75h100M75 25v100" stroke="currentColor" opacity=".3" />
        <text x="75" y="17">
          N
        </text>
        <text x="137" y="79">
          E
        </text>
        <text x="75" y="141">
          S
        </text>
        <text x="13" y="79">
          W
        </text>
        {horizon.samples.map((item) => {
          const radians = (item.azimuth_deg * Math.PI) / 180;
          return (
            <circle
              key={item.azimuth_deg}
              r={sample === item ? 5 : 3}
              cx={75 + 50 * Math.sin(radians)}
              cy={75 - 50 * Math.cos(radians)}
            />
          );
        })}
      </svg>
      <div>
        <p>
          {horizon.samples.length}{" "}
          {sparse
            ? "recorded bearings. Directions between them were not measured directly."
            : "interpolated profile angles. Original measurement bearings are unavailable."}
        </p>
        {horizon.sky_view_factor != null && (
          <p>
            Estimated fraction of visible sky{" "}
            {horizon.sky_view_factor.toFixed(2)}.
          </p>
        )}
        {horizon.missing_data?.map((item) => (
          <p key={item}>{item}</p>
        ))}
        {sample && (
          <>
            <label>
              Review bearing
              <select
                value={sample.azimuth_deg}
                onChange={(event) => select(event.target.value)}
              >
                {horizon.samples.map((item) => (
                  <option key={item.azimuth_deg} value={item.azimuth_deg}>
                    {item.azimuth_deg}°
                  </option>
                ))}
              </select>
            </label>
            <p>
              Obstruction angle {sample.elevation_deg}°
              {sample.uncertainty_deg != null &&
                ` · ±${sample.uncertainty_deg}° reported uncertainty`}
            </p>
          </>
        )}
        <p>
          {profile.geometry_provenance.source} ·{" "}
          {provenanceLabel(profile.geometry_provenance)}
        </p>
      </div>
    </div>
  );
}
