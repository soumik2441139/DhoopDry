const directions = [
  { name: "North", label: "N", degrees: 0, x: 54, y: 19 },
  { name: "East", label: "E", degrees: 90, x: 92, y: 58 },
  { name: "South", label: "S", degrees: 180, x: 54, y: 96 },
  { name: "West", label: "W", degrees: 270, x: 16, y: 58 },
];

const floors = [
  { label: "G", name: "Ground level", height: 0 },
  { label: "1st", name: "First floor", height: 3 },
  { label: "2nd", name: "Second floor", height: 6 },
  { label: "3rd", name: "Third floor", height: 9 },
  { label: "Roof", name: "Rooftop", height: 12 },
];

export function SpotGeometry({
  spots,
  spotId,
  selectSpot,
  orientation,
  selectOrientation,
  height,
  selectHeight,
}: {
  spots: { id: string; name: string }[];
  spotId: string;
  selectSpot: (id: string) => void;
  orientation: number | undefined;
  selectOrientation: (degrees: number | undefined) => void;
  height: string;
  selectHeight: (metres: string) => void;
}) {
  return (
    <div className="stitch-geometry">
      <label>
        Configure spot
        <select value={spotId} onChange={(event) => selectSpot(event.target.value)}>
          {spots.map((spot) => <option key={spot.id} value={spot.id}>{spot.name}</option>)}
        </select>
      </label>
      <fieldset className="stitch-configuration-card">
        <legend>Facing direction</legend>
        <div className="stitch-geometry-art">
          <span>{directions.find((direction) => direction.degrees === orientation)?.name ?? "Unspecified"}</span>
          <svg width="108" height="108" viewBox="0 0 108 108" aria-hidden="true">
            <circle cx="54" cy="54" r="46" fill="var(--ivory)" stroke="var(--line)" strokeWidth="2" />
            <circle cx="54" cy="54" r="32" fill="none" stroke="var(--line)" strokeDasharray="3 3" />
            {directions.map(({ label, x, y }) => (
              <text key={label} x={x} y={y} fill="var(--muted)" textAnchor="middle" fontSize="10">{label}</text>
            ))}
            {orientation != null && (
              <g transform={`rotate(${orientation} 54 54)`}>
                <polygon points="54,18 59,54 49,54" fill="#F4B942" stroke="var(--navy)" />
                <polygon points="54,82 58,54 50,54" fill="#B5C9DA" />
              </g>
            )}
            <circle cx="54" cy="54" r="5" fill="var(--navy)" />
          </svg>
        </div>
        <div className="stitch-geometry-options">
          {directions.map(({ name, label, degrees }) => (
            <button key={degrees} type="button" aria-label={name} aria-pressed={orientation === degrees}
              onClick={() => selectOrientation(orientation === degrees ? undefined : degrees)}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="stitch-configuration-card">
        <legend>Floor level</legend>
        <div className="stitch-geometry-art">
          <svg width="72" height="84" viewBox="0 0 72 84" aria-hidden="true">
            <rect x="10" y="10" width="52" height="68" rx="2" fill="var(--soft)" stroke="var(--navy)" />
            <line x1="4" y1="78" x2="68" y2="78" stroke="var(--navy)" />
            {floors.map(({ height: metres }, i) => (
              <rect key={metres} x="12" y={64 - i * 13} width="48" height="10"
                fill={height === String(metres) ? "#F4B942" : "var(--surface)"} stroke="var(--line)" />
            ))}
          </svg>
          <p>Estimated presets. Edit the height if you know the actual measurement.</p>
        </div>
        <div className="stitch-geometry-options">
          {floors.map(({ label, name, height: metres }) => (
            <button key={metres} type="button" aria-label={`${name}, about ${metres} metres`} aria-pressed={height === String(metres)}
              onClick={() => selectHeight(String(metres))}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
