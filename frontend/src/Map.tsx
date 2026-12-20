import { useEffect, useRef, useState } from "react";
import {
  Map,
  Marker,
  NavigationControl,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import type { FeatureCollection, LineString } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Point, S } from "./services/api";
import { androidMaps, mapStyleUrl } from "./services/mapConfig";
import { androidMapRequest, isLocationMapsResource, registerAndroidMapTransport } from "./services/androidMap";

if (androidMaps) registerAndroidMapTransport();

const shadeLayer = "dhoopdry-shade-directions";
function directions(
  point: Point,
  rays: S["HorizonRayEvidence"][],
): FeatureCollection<LineString> {
  const radians = Math.PI / 180;
  const latitude = point.latitude * radians;
  const longitude = point.longitude * radians;
  const distance = 35 / 6371000;
  return {
    type: "FeatureCollection",
    features: rays.map((ray) => {
      const direction = ray.azimuth_deg * radians;
      const endLatitude = Math.asin(
        Math.sin(latitude) * Math.cos(distance) +
          Math.cos(latitude) * Math.sin(distance) * Math.cos(direction),
      );
      const endLongitude =
        longitude +
        Math.atan2(
          Math.sin(direction) * Math.sin(distance) * Math.cos(latitude),
          Math.cos(distance) - Math.sin(latitude) * Math.sin(endLatitude),
        );
      return {
        type: "Feature",
        properties: { supported: ray.elevation_deg != null },
        geometry: {
          type: "LineString",
          coordinates: [
            [point.longitude, point.latitude],
            [endLongitude / radians, endLatitude / radians],
          ],
        },
      };
    }),
  };
}

const style: string | StyleSpecification | undefined =
  mapStyleUrl ||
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
  activePin,
  onPick,
  shade,
}: {
  point: Point;
  pins: Record<string, Point>;
  activePin?: string;
  onPick?: (p: Point) => void;
  shade?: { point: Point; evidence: S["HorizonEvidence"] };
}) {
  const container = useRef<HTMLDivElement>(null);
  const [error, set] = useState("");
  const callback = useRef(onPick);
  callback.current = onPick;
  const [map, save] = useState<Map>();
  const shadeRays = shade?.evidence.rays;
  const shadeLatitude = shade?.point.latitude;
  const shadeLongitude = shade?.point.longitude;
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
          if (isLocationMapsResource(u)) {
            if (androidMaps) return { url: androidMapRequest(u) };
            if (!key) return { url: resource };
            u.searchParams.set("key", key);
            return { url: u.href };
          }
          return { url: resource };
        },
      });
      m.on("error", (event) =>
        set(event.error?.message === "Map authorization denied"
          ? "Map authorization failed. Use coordinates or update the approved mobile map key."
          : "Some map data is unavailable. You can still use coordinates."),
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
    const data =
      shadeRays && shadeLatitude != null && shadeLongitude != null
        ? directions(
            { latitude: shadeLatitude, longitude: shadeLongitude },
            shadeRays,
          )
        : { type: "FeatureCollection" as const, features: [] };
    function update() {
      if (!map) return;
      const source = map.getSource<GeoJSONSource>(shadeLayer);
      if (source) source.setData(data);
      else if (data.features.length) {
        map.addSource(shadeLayer, { type: "geojson", data });
        map.addLayer({
          id: shadeLayer,
          source: shadeLayer,
          type: "line",
          paint: {
            "line-width": 2,
            "line-color": ["case", ["get", "supported"], "#a65100", "#67777f"],
            "line-opacity": ["case", ["get", "supported"], 0.9, 0.4],
          },
        });
      }
    }
    if (map.loaded() || map.getSource(shadeLayer)) update();
    else map.once("idle", update);
    return () => {
      map.off("idle", update);
    };
  }, [map, shadeLatitude, shadeLongitude, shadeRays]);
  useEffect(() => {
    if (!map) return;
    map.jumpTo({ center: [point.longitude, point.latitude] });
  }, [map, point.latitude, point.longitude]);
  useEffect(() => {
    if (!map) return;
    const marks = Object.entries({ Location: point, ...pins }).map(
      ([name, p], i) => {
        const selected = name === (activePin || "Location");
        const marker = new Marker({
          color: selected ? "#a65100" : i ? "#457b71" : "#214860",
          scale: selected ? 1.15 : 0.9,
        })
          .setLngLat([p.longitude, p.latitude])
          .addTo(map);
        marker.getElement().title = selected ? `${name} (active pin)` : name;
        return marker;
      },
    );
    return () => marks.forEach((m) => m.remove());
  }, [map, point.latitude, point.longitude, pins, activePin]);
  return (
    <>
      {style ? (
        <div
          ref={container}
          className="maplibre-frame"
          role="group"
          aria-label="Drying spot map"
        />
      ) : (
        <p>Basemap unavailable. Use coordinates instead.</p>
      )}
      <p>{error}</p>
      {shade && style && (
        <p>
          Amber bearings have horizon evidence. Grey bearings are unknown. Lines
          show directions only.
        </p>
      )}
    </>
  );
}
