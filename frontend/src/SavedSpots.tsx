import { Building2, House, Trees } from "lucide-react";
import { useState } from "react";

export type SpotPreset = {
  type: "roof" | "balcony" | "yard";
  name: string;
  height: string;
  orientation?: number;
  sheltered: boolean;
};

const storageKey = "dhoopdry.saved-spot-settings.v1";
const icons = { roof: House, balcony: Building2, yard: Trees };

function readPresets(): SpotPreset[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((item): item is SpotPreset =>
      item != null && Object.hasOwn(icons, item.type) &&
      typeof item.name === "string" && typeof item.height === "string" &&
      item.height.trim() !== "" && Number(item.height) >= 0 && Number(item.height) <= 1000 &&
      typeof item.sheltered === "boolean" &&
      (item.orientation === undefined || [0, 90, 180, 270].includes(item.orientation)),
    );
  } catch {
    return [];
  }
}

export function SavedSpots({
  configured,
  restore,
}: {
  configured: SpotPreset | undefined;
  restore: (spot: SpotPreset) => void;
}) {
  const [saved, setSaved] = useState(readPresets);
  const [message, setMessage] = useState("");

  function persist(updated: SpotPreset[], success: string) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
      setSaved(updated);
      setMessage(success);
    } catch {
      setMessage("This browser did not allow local storage.");
    }
  }

  return (
    <section id="saved" className="stitch-result-stack">
      <h1>Saved spots</h1>
      <p>Save the spot settings on this device. Restored spots use your current forecast location and start without a horizon profile.</p>
      {configured && (
        <button className="primary" type="button" onClick={() => persist(
          [...saved.filter((spot) => spot.type !== configured.type), configured],
          `${configured.name} saved on this device.`,
        )}>
          Save settings for {configured.name}
        </button>
      )}
      {message && <p role="status">{message}</p>}
      {saved.length === 0 && <p>No saved spots yet.</p>}
      {saved.map((spot) => {
        const Icon = icons[spot.type];
        return (
          <article key={spot.type} className="panel">
            <h2><Icon size={20} aria-hidden="true" /> {spot.name}</h2>
            <p>{spot.height} m above ground · {spot.sheltered ? "Rain shelter" : "Open to rain"}</p>
            <button type="button" onClick={() => restore(spot)}>Use {spot.name}</button>{" "}
            <button type="button" onClick={() => persist(
              saved.filter((item) => item.type !== spot.type),
              `${spot.name} removed.`,
            )}>Remove {spot.name}</button>
          </article>
        );
      })}
      <a className="inline-link" href="#spots">Back to spot setup</a>
    </section>
  );
}
