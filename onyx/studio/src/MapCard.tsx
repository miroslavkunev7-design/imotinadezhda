import { useEffect, useRef, useState } from "react";
import type { SurfaceRecord } from "./DynamicUIRenderer";

type Marker = { lat: number; lng: number; title?: string; popup?: string };
type Line = { points: number[][]; color?: string; label?: string };

function asMarkers(value: unknown): Marker[] {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const row = item as Marker;
        const lat = Number(row.lat);
        const lng = Number(row.lng);
        return Number.isFinite(lat) && Number.isFinite(lng) ? [{ lat, lng, title: row.title, popup: row.popup }] : [];
      })
    : [];
}

function asLines(value: unknown): Line[] {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const row = item as Line;
        return Array.isArray(row.points) ? [{ points: row.points, color: row.color, label: row.label }] : [];
      })
    : [];
}

/** Offline drawing when OSM tiles cannot load. Coordinates stay geographic, the box is the current bounds. */
function FallbackMap({ spec }: { spec: SurfaceRecord }) {
  const markers = asMarkers(spec.markers);
  const lines = asLines(spec.polylines);
  const lats = markers.map((item) => item.lat);
  const lngs = markers.map((item) => item.lng);
  const minLat = Math.min(...(lats.length ? lats : [42.6]));
  const maxLat = Math.max(...(lats.length ? lats : [42.8]));
  const minLng = Math.min(...(lngs.length ? lngs : [23.2]));
  const maxLng = Math.max(...(lngs.length ? lngs : [23.4]));
  const pad = 0.02;
  const project = (lat: number, lng: number) => {
    const x = ((lng - (minLng - pad)) / (maxLng - minLng + pad * 2 || 1)) * 100;
    const y = (1 - (lat - (minLat - pad)) / (maxLat - minLat + pad * 2 || 1)) * 100;
    return { x, y };
  };
  return (
    <svg viewBox="0 0 100 100" className="h-56 w-full rounded-xl bg-[#132033] md:h-72" role="img" aria-label={String(spec.title || "Карта")}>
      <rect width="100" height="100" fill="#132033" />
      {lines.map((line, index) => (
        <polyline
          key={index}
          fill="none"
          stroke={line.color || "#8aa4ff"}
          strokeWidth="1.4"
          points={line.points.map((point) => {
            const pos = project(Number(point[0]), Number(point[1]));
            return `${pos.x},${pos.y}`;
          }).join(" ")}
        />
      ))}
      {markers.map((marker, index) => {
        const pos = project(marker.lat, marker.lng);
        return (
          <g key={index}>
            <circle cx={pos.x} cy={pos.y} r="2.2" fill="#8aa4ff" />
            <text x={pos.x + 3} y={pos.y + 1} fill="#e8ecf4" fontSize="3.4">
              {marker.title || ""}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export default function MapCard({ spec }: { spec: SurfaceRecord }) {
  const host = useRef<HTMLDivElement>(null);
  const [offline, setOffline] = useState(false);
  const markers = asMarkers(spec.markers);
  const lines = asLines(spec.polylines);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let cancelled = false;
    let map: { remove: () => void } | null = null;
    const start = async () => {
      try {
        const leaflet = await import("leaflet");
        await import("leaflet/dist/leaflet.css");
        if (cancelled || !host.current) return;
        const center = Array.isArray(spec.center) ? (spec.center as number[]) : [markers[0]?.lat || 42.6977, markers[0]?.lng || 23.3219];
        const instance = leaflet.map(host.current, { zoomControl: true, attributionControl: true }).setView([center[0], center[1]], Number(spec.zoom) || 12);
        const tiles = leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18,
          attribution: "&copy; OpenStreetMap",
        });
        tiles.on("tileerror", () => setOffline(true));
        tiles.addTo(instance);
        markers.forEach((marker) => {
          leaflet
            .circleMarker([marker.lat, marker.lng], { radius: 8, color: "#8aa4ff", fillColor: "#8aa4ff", fillOpacity: 0.9 })
            .addTo(instance)
            .bindPopup(marker.popup || marker.title || "");
        });
        lines.forEach((line) => {
          leaflet.polyline(
            line.points.map((point) => [Number(point[0]), Number(point[1])] as [number, number]),
            { color: line.color || "#8aa4ff", weight: 4 },
          ).addTo(instance);
        });
        if (Array.isArray(spec.bounds) && spec.bounds.length === 2) {
          const bounds = spec.bounds as number[][];
          instance.fitBounds([
            [bounds[0][0], bounds[0][1]],
            [bounds[1][0], bounds[1][1]],
          ]);
        }
        map = instance;
        window.setTimeout(() => instance.invalidateSize(), 80);
      } catch {
        if (!cancelled) setOffline(true);
      }
    };
    void start();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [spec, markers, lines]);

  return (
    <article className="mt-3 w-full min-w-0 max-w-3xl rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      <h3 className="prose-text font-semibold">{String(spec.title || "Карта")}</h3>
      <p className="hint mt-1">OpenStreetMap, без ключ. Ако плочките липсват, остава локалната схема.</p>
      <div className="relative mt-3 max-w-full overflow-hidden rounded-xl">
        {offline ? <FallbackMap spec={spec} /> : <div ref={host} className="h-56 w-full md:h-72" />}
      </div>
      {markers.length ? (
        <ul className="mt-3 space-y-1">
          {markers.map((marker, index) => (
            <li key={index} className="prose-text min-h-11 rounded-xl bg-onyx-900 px-3 py-2">
              <span className="font-medium">{marker.title || "Точка"}</span>
              {marker.popup ? <span className="text-slate-400"> · {marker.popup}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
