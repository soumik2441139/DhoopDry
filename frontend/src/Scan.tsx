import { useState, useRef, useEffect } from "react";
import { message, scan, type S, type Point } from "./services/api";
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
        {note} {reading} Camera stays on this device. The guide does not measure
        height.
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
    [error, fail] = useState(""),
    [busy, set] = useState(false);
  const ctrl = useRef(new AbortController());
  useEffect(() => () => ctrl.current.abort(), []);
  async function submit() {
    set(true);
    fail("");
    try {
      const profile = await scan(
        { location: point, samples, measurement_uncertainty_deg: +unc },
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
        From your drying spot, record at least three directions. Measure
        clockwise from true north (east 90°, south 180°, west 270°). Enter the
        skyline angle above horizontal.
      </p>
      <Guide />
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
        disabled={!az || !el || +az < 0 || +az >= 360 || Math.abs(+el) > 90}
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
        Measurement uncertainty (± degrees)
        <input
          type="number"
          step="any"
          value={unc}
          onChange={(e) => u(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="my-3"
        disabled={
          editing !== undefined || samples.length < 3 || !unc || +unc < 0
        }
        onClick={submit}
      >
        {busy ? "Submitting…" : "Apply horizon"}
      </button>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
