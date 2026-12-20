import { useState, useRef, useEffect } from "react";
import { message, scan, type S, type Point } from "./services/api";
const cardinal = [
  { label: "North", short: "N", angle: 0 },
  { label: "East", short: "E", angle: 90 },
  { label: "South", short: "S", angle: 180 },
  { label: "West", short: "W", angle: 270 },
];
const roughUncertainty = 10;

function Guide() {
  const video = useRef<HTMLVideoElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [note, set] = useState(""),
    [reading, read] = useState(""),
    [preview, show] = useState(false);
  const live = useRef(true);
  const [starting, setStarting] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  function orientation(e: DeviceOrientationEvent) {
    const heading =
      (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading ??
      (e.absolute && e.alpha != null ? (360 - e.alpha) % 360 : null);
    read(
      heading == null
        ? "No compass heading. Use manual bearings."
        : "Approximate heading " +
            Math.round(heading) +
            "°. Verify against true north.",
    );
  }
  function stop() {
    stream.current?.getTracks().forEach((t) => t.stop());
    window.removeEventListener("deviceorientation", orientation);
    window.removeEventListener("deviceorientationabsolute", orientation);
  }
  useEffect(
    () => () => {
      live.current = false;
      stop();
    },
    [],
  );
  async function start() {
    setStarting(true);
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
      if (!live.current) return;
      window.addEventListener("deviceorientation", orientation);
      window.addEventListener("deviceorientationabsolute", orientation);
      read("Waiting for compass. Manual entry remains available.");
    } catch {
      read("Compass unavailable. Use manual bearings.");
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      stream.current = media;
      if (!live.current || !video.current) {
        stop();
        return;
      }
      video.current.srcObject = media;
      show(true);
      const ctx = canvas.current?.getContext("2d");
      if (ctx) {
        ctx.strokeStyle = "white";
        ctx.lineWidth = 2;
        ctx.strokeRect(100, 90, 120, 1);
        ctx.strokeRect(160, 70, 1, 40);
      }
    } catch {
      set("Preview unavailable. Enter measurements manually.");
    } finally {
      if (live.current) setStarting(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        disabled={starting}
        onClick={
          preview
            ? () => {
                stop();
                show(false);
                read("");
              }
            : start
        }
      >
        {starting
          ? "Opening sensors…"
          : preview
            ? "Stop preview"
            : "Camera & compass"}
      </button>
      <div className="relative max-w-sm" hidden={!preview}>
        <video className="w-full" autoPlay playsInline muted ref={video} />
        <canvas
          ref={canvas}
          width="320"
          height="180"
          className="absolute inset-0 w-full h-full"
        />
      </div>
      <p>
        {note} {reading} The camera helps you aim. Enter the skyline angle
        yourself. The preview stays on this device.
      </p>
    </div>
  );
}
export function Scan({
  point,
  save,
}: {
  point: Point;
  save: (profile: S["SkyScanProfile"]) => void;
}) {
  const [samples, update] = useState<S["ObstructionSample"][]>([]);
  const [editing, setEditing] = useState<number>();
  const [az, a] = useState("0"),
    [el, b] = useState(""),
    [unc, u] = useState(""),
    [rough, setRough] = useState(true),
    [error, fail] = useState(""),
    [busy, set] = useState(false);
  const ctrl = useRef(new AbortController());
  useEffect(() => () => ctrl.current.abort(), []);
  const direction = cardinal.find((item) => String(item.angle) === az);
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
    editing !== undefined || el !== ""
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
      const profile = await scan(
        {
          location: point,
          samples,
          measurement_uncertainty_deg: rough ? roughUncertainty : +unc,
        },
        ctrl.current.signal,
      );
      if (!ctrl.current.signal.aborted) save(profile);
    } catch (e) {
      fail(message(e));
    } finally {
      set(false);
    }
  }
  return (
    <fieldset disabled={busy} className="my-4">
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
      <Guide />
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
        disabled={!canSave}
        onClick={() => {
          update([
            ...samples.filter(
              (s) => s.azimuth_deg !== +az && s.azimuth_deg !== editing,
            ),
            { azimuth_deg: +az, elevation_deg: +el },
          ]);
          setEditing(undefined);
          a(String((+az + 90) % 360));
          b("");
        }}
      >
        {editing === undefined ? "Save direction" : "Save correction"}
      </button>
      {samples.length > 0 && (
        <p>
          Select a saved measurement to correct it, then save the direction
          again.
        </p>
      )}
      <div className="flex flex-wrap gap-2 my-3">
        {samples.map((s) => (
          <button
            type="button"
            key={s.azimuth_deg}
            onClick={() => {
              a(String(s.azimuth_deg));
              b(String(s.elevation_deg));
              setEditing(s.azimuth_deg);
            }}
          >
            {s.azimuth_deg}° → {s.elevation_deg}° · Edit
          </button>
        ))}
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
