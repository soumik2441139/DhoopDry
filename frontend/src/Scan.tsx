import { useState, useRef, useEffect, useCallback } from "react";
import { message, scan, type S, type Point } from "./services/api";
function Guide({ onCapture }: { onCapture: (azimuth: number, elevation: number) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [note, set] = useState(""),
    [reading, read] = useState<{ heading: number | null; pitch: number | null }>({ heading: null, pitch: null }),
    [preview, show] = useState(false);
  const live = useRef(true);
  const [starting, setStarting] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const orientation = useCallback((e: DeviceOrientationEvent) => {
    // Only a portrait, upright phone is supported. beta is an approximate
    // camera elevation when the rear camera is aligned with the phone body.
    const portrait = (window.screen.orientation?.angle ?? 0) === 0 &&
      window.matchMedia("(orientation: portrait)").matches;
    const heading =
      portrait ? ((e as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading ??
      (e.absolute && e.alpha != null ? (360 - e.alpha) % 360 : null)) : null;
    const pitch = portrait && e.beta != null && e.beta >= 0 && e.beta <= 180 &&
      e.gamma != null && Math.abs(e.gamma) < 25 ? e.beta - 90 : null;
    read({ heading, pitch });
  }, []);
  const stop = useCallback(() => {
    generation.current++;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    window.removeEventListener("deviceorientation", orientation);
    window.removeEventListener("deviceorientationabsolute", orientation);
  }, [orientation]);
  useEffect(
    () => {
      live.current = true;
      const hide = () => {
        if (document.hidden) {
          stop();
          show(false);
          read({ heading: null, pitch: null });
        }
      };
      document.addEventListener("visibilitychange", hide);
      return () => {
        live.current = false;
        document.removeEventListener("visibilitychange", hide);
        stop();
      };
    },
    [stop],
  );
  async function start() {
    setStarting(true);
    read({ heading: null, pitch: null });
    const attempt = ++generation.current;
    set("");
    try {
      const sensor =
        window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
          requestPermission?: () => Promise<string>;
        };
      if (!sensor || (sensor.requestPermission &&
          (await sensor.requestPermission()) !== "granted"))
        throw Error();
      if (!live.current || attempt !== generation.current || document.hidden) {
        if (live.current) setStarting(false);
        return;
      }
      window.addEventListener("deviceorientation", orientation);
      window.addEventListener("deviceorientationabsolute", orientation);
    } catch {
      set("Compass unavailable. Use manual bearings.");
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error("Camera unavailable");
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      stream.current = media;
      if (!live.current || attempt !== generation.current || document.hidden || !video.current) {
        media.getTracks().forEach((track) => track.stop());
        stop();
        return;
      }
      video.current.srcObject = media;
      show(true);
    } catch {
      stop();
      set((old) => old + " Preview unavailable. Enter measurements manually.");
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
                read({ heading: null, pitch: null });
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
      <div className="scan-preview" hidden={!preview}>
        <video autoPlay playsInline muted ref={video} />
        <span className="scan-crosshair" aria-hidden="true" />
        <div className="scan-readout" aria-live="off">
          <span>Heading: {reading.heading == null ? "unavailable" : `${Math.round(reading.heading)}° approx.`}</span>
          <span>Elevation: {reading.pitch == null ? "unavailable" : `${Math.round(reading.pitch)}° approx.`}</span>
        </div>
      </div>
      {preview && <button type="button" disabled={reading.heading == null || reading.pitch == null} onClick={() => onCapture(reading.heading!, reading.pitch!)}>Use approximate reading</button>}
      <p>
        {note} Hold your phone upright in portrait and align the crosshair with the obstruction’s top edge. Sensor readings may be inaccurate near metal or without compass calibration. Check true north and the angle before saving. Camera stays on this device.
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
  const [sensorDraft, markSensorDraft] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [sensorBearings, setSensorBearings] = useState<number[]>([]);
  const ctrl = useRef(new AbortController());
  useEffect(() => () => ctrl.current.abort(), []);
  async function submit() {
    set(true);
    fail("");
    try {
      const profile = await scan(
        { location: point, samples, measurement_uncertainty_deg: +unc,
          orientation_calibration: sensorBearings.length > 0 ? "Approximate portrait device orientation; user reviewed bearing and angle against local reference" : "Manual true-north bearing and skyline elevation entered by user" },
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
      <Guide onCapture={(heading, pitch) => {
        a(String((Math.round(heading) + 360) % 360));
        b(String(Math.round(pitch)));
        markSensorDraft(true);
        confirm(false);
      }} />
      {sensorDraft && <label className="scan-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} /> I checked the suggested bearing against true north and corrected the skyline angle below.</label>}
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
        disabled={(sensorDraft && !confirmed) || !az || !el || +az < 0 || +az >= 360 || +el < -90 || +el > 90}
        onClick={() => {
          update([
            ...samples.filter(
              (s) => s.azimuth_deg !== +az && s.azimuth_deg !== editing,
            ),
            { azimuth_deg: +az, elevation_deg: +el },
          ]);
          setSensorBearings((current) => [
            ...current.filter((bearing) => bearing !== +az && bearing !== editing),
            ...(sensorDraft ? [+az] : []),
          ]);
          setEditing(undefined);
          markSensorDraft(false);
          confirm(false);
          a(String((+az + 90) % 360));
          b("");
        }}
      >
        {editing === undefined ? "Save direction" : "Save correction"}
      </button>
      {samples.length > 0 && (
        <p>
          Measured directions: {samples.map((s) => `${s.azimuth_deg}°`).join(", ")}.
          Other directions have not been measured. Select a sample to edit or discard it.
        </p>
      )}
      <div className="flex flex-wrap gap-2 my-3">
        {samples.map((s) => (
          <div key={s.azimuth_deg} className="scan-sample">
            <button type="button" onClick={() => {
              a(String(s.azimuth_deg));
              b(String(s.elevation_deg));
              setEditing(s.azimuth_deg);
              markSensorDraft(sensorBearings.includes(s.azimuth_deg));
              confirm(false);
            }}>
              {s.azimuth_deg}° → {s.elevation_deg}° · Edit
            </button>
            <button type="button" aria-label={`Discard ${s.azimuth_deg}° measurement`} onClick={() => {
              update((current) => current.filter((item) => item.azimuth_deg !== s.azimuth_deg));
              setSensorBearings((current) => current.filter((bearing) => bearing !== s.azimuth_deg));
              if (editing === s.azimuth_deg) {
                setEditing(undefined);
                markSensorDraft(false);
                confirm(false);
                b("");
              }
            }}>Discard</button>
          </div>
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
          editing !== undefined || sensorDraft || samples.length < 3 || !unc || +unc < 0
        }
        onClick={submit}
      >
        {busy ? "Submitting…" : "Apply horizon"}
      </button>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
