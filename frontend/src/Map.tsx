import { useEffect, useRef, useState } from "react";
import {
  Map,
  Marker,
  NavigationControl,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Point } from "./services/api";

const url = import.meta.env.VITE_MAP_STYLE_URL;
const style: string | StyleSpecification | undefined =
  url ||
  (import.meta.env.DEV
    ? {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            maxzoom: 19,
            attribution:
              '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
          },
        },
        layers: [{ id: "osm", type: "raster", source: "osm" }],
      }
    : undefined);
export default function SpotMap({
  point,
  pins,
  onPick,
}: {
  point: Point;
  pins: Record<string, Point>;
  onPick?: (p: Point) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [error, set] = useState("");
  const callback = useRef(onPick);
  callback.current = onPick;
  const [map, save] = useState<Map>();
  useEffect(() => {
    if (!container.current || !style) return;
    let m: Map;
    try {
      m = new Map({
        container: container.current,
        style,
        zoom: 16,
        center: [point.longitude, point.latitude],
        attributionControl: { compact: false },
        transformRequest: (resource) => {
          const key = import.meta.env.VITE_AMAZON_LOCATION_API_KEY;
          const u = new URL(resource, window.location.href);
          if (
            key &&
            u.protocol === "https:" &&
            /^maps\.geo\.[a-z0-9-]+\.(?:amazonaws\.com|api\.aws)$/.test(u.hostname)
          ) {
            u.searchParams.set("key", key);
            return { url: u.href };
          }
          return { url: resource };
        },
      });
      m.on("error", () =>
        set("Some map data is unavailable. You can still use coordinates."),
      );
      m.on("click", (e) =>
        callback.current?.({
          latitude: e.lngLat.lat,
          longitude: e.lngLat.wrap().lng,
        }),
      );
      m.addControl(new NavigationControl());
      save(m);
    } catch {
      set("Map unavailable. Use coordinates instead.");
      return;
    }
    return () => m.remove();
  }, []);
  useEffect(() => {
    if (!map) return;
    map.jumpTo({ center: [point.longitude, point.latitude] });
  }, [map, point.latitude, point.longitude]);
  useEffect(() => {
    if (!map) return;
    const marks = Object.entries({ Location: point, ...pins }).map(
      ([name, p], i) => {
        const marker = new Marker({ color: i ? "#ba5900" : "#214860" })
          .setLngLat([p.longitude, p.latitude])
          .addTo(map);
        marker.getElement().title = name;
        return marker;
      },
    );
    return () => marks.forEach((m) => m.remove());
  }, [map, point.latitude, point.longitude, pins]);
  return (
    <>
      {style ? (
        <div ref={container} style={{ height: 270, borderRadius: 14 }} />
      ) : (
        <p>Basemap unavailable. Use coordinates instead.</p>
      )}
      <p>{error}</p>
    </>
  );
}
