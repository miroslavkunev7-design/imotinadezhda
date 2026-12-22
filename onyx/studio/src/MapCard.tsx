import type { LatLngBoundsLiteral, Map as LeafletMap, Marker as LeafletMarker } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, forAgent } from "./api";
import type { SurfaceRecord } from "./DynamicUIRenderer";
import { SurfaceCard, useSurface } from "./surface";

type Point = [number, number];
type Marker = { lat: number; lng: number; title: string; popup: string; note: string; exact: boolean };
type Line = { points: Point[]; label: string; km: number | null; note: string };
type Config = { tiles: string; attribution: string };
type Place = { name: string; lat: number; lng: number; people: number };

const OWN: Config = { tiles: "", attribution: "Собствена основа на Onyx: граница, реки и пътища от Natural Earth, имена на места от GeoNames (CC BY 4.0)." };
const MARK = "#8aa4ff";
/** After so many pictures that did not come and none that did, the address of the owner does not answer. */
const LOST_TILES = 4;

const list = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value : []);
const point = (value: unknown): Point | null => {
  const [lat, lng] = Array.isArray(value) ? value.map(Number) : [NaN, NaN];
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
};

function readSpec(spec: SurfaceRecord) {
  const markers: Marker[] = list(spec.markers).flatMap((row) => {
    const at = point([row.lat, row.lng]);
    return at ? [{ lat: at[0], lng: at[1], title: String(row.title || "Точка"), popup: String(row.popup || ""), note: String(row.note || ""), exact: row.exact !== false }] : [];
  });
  const lines: Line[] = list(spec.polylines).flatMap((row) => {
    const points = list(row.points).flatMap((item) => {
      const at = point(item);
      return at ? [at] : [];
    });
    return points.length > 1 ? [{ points, label: String(row.label || ""), km: Number(row.km) || null, note: String(row.note || "") }] : [];
  });
  return { markers, lines };
}

let config: Promise<Config> | null = null;
/** Whether the owner has set an address for map pictures. Nothing outside is asked before this is known. */
function mapConfig(): Promise<Config> {
  config ||= api<Config>("/api/map/config").catch(() => {
    config = null;
    return OWN;
  });
  return config;
}

/** Text of a popup or a label is put as text, so a name with „<“ stays a name. */
function words(...lines: string[]): HTMLElement {
  const box = document.createElement("div");
  lines.filter(Boolean).forEach((line, index) => {
    const row = document.createElement("p");
    row.className = index ? "onyx-map-note" : "onyx-map-name";
    row.textContent = line;
    box.append(row);
  });
  return box;
}

/** Our own map: the outline, the rivers, the roads and the names of the places. Everything comes from the Onyx server. */
async function drawOwnBase(leaflet: typeof import("leaflet"), map: LeafletMap, agentId: string, marked: Point[], alive: () => boolean) {
  const base = (await import("./bulgaria.json")).default;
  if (!alive()) return;
  // Under the points and the routes, however late it comes.
  [["onyx-base", "250"], ["onyx-names", "300"]].forEach(([name, layer]) => {
    const pane = map.createPane(name);
    pane.style.zIndex = layer;
    pane.style.pointerEvents = "none";
  });
  const renderer = leaflet.canvas({ padding: 0.5, pane: "onyx-base" });
  const still = { renderer, interactive: false };
  leaflet.polygon(base.outline as Point[], { ...still, color: "#5b6b86", weight: 1.5, fillColor: "#1b2a40", fillOpacity: 1 }).addTo(map);
  (base.rivers as unknown as Point[][]).forEach((points) => leaflet.polyline(points, { ...still, color: "#2f5f93", weight: 1.5 }).addTo(map));
  (base.roads as unknown as Array<[number, Point[]]>).forEach(([rank, points]) =>
    leaflet.polyline(points, { ...still, color: rank === 1 ? "#a08a5a" : "#56617a", weight: rank === 1 ? 2.5 : 1.25 }).addTo(map),
  );
  const names = leaflet.layerGroup().addTo(map);
  let turn = 0;
  const label = async () => {
    const mine = ++turn;
    const [box, size] = [map.getBounds(), map.getSize()];
    const query = `south=${Math.max(-90, box.getSouth())}&west=${Math.max(-180, box.getWest())}&north=${Math.min(90, box.getNorth())}&east=${Math.min(180, box.getEast())}&limit=${Math.min(80, Math.round((size.x * size.y) / 4500))}`;
    const found = await api<{ places: Place[] }>(forAgent(`/api/map/places?${query}`, agentId)).catch(() => null);
    if (!found || mine !== turn || !alive()) return;
    names.clearLayers();
    // The biggest places take their room first; a name that would lie over another one is left out.
    const taken = marked.map((item): [number, number, number, number] => {
      const at = map.latLngToContainerPoint(item);
      return [at.x - 14, at.y - 34, at.x + 14, at.y + 12];
    });
    [...found.places]
      .sort((left, right) => right.people - left.people)
      .forEach((place) => {
        const at = map.latLngToContainerPoint([place.lat, place.lng]);
        const half = place.name.length * 3.6 + 8;
        const mineBox: [number, number, number, number] = [at.x - half, at.y - 4, at.x + half, at.y + 20];
        if (taken.some((other) => mineBox[0] < other[2] && mineBox[2] > other[0] && mineBox[1] < other[3] && mineBox[3] > other[1])) return;
        taken.push(mineBox);
        const icon = leaflet.divIcon({ className: "onyx-map-place", html: "", iconSize: [0, 0] });
        const mark: LeafletMarker = leaflet.marker([place.lat, place.lng], { icon, pane: "onyx-names", interactive: false, keyboard: false }).addTo(names);
        const text = document.createElement("span");
        text.textContent = place.name;
        mark.getElement()?.append(text);
      });
  };
  map.on("moveend", () => void label());
  void label();
}

export function MapBody({ spec }: { spec: SurfaceRecord }) {
  const { agentId } = useSurface();
  const host = useRef<HTMLDivElement>(null);
  const { markers, lines } = useMemo(() => readSpec(spec), [spec]);
  const [base, setBase] = useState<Config>(OWN);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let open = true;
    let map: LeafletMap | null = null;
    const alive = () => open;
    (async () => {
      const [leaflet, chosen] = await Promise.all([import("leaflet"), mapConfig()]);
      const node = host.current;
      if (!open || !node) return;
      setBase(chosen);
      const touch = window.matchMedia("(pointer: coarse)").matches;
      // One finger keeps scrolling the conversation; two fingers move the map.
      map = leaflet.map(node, { attributionControl: false, zoomControl: false, scrollWheelZoom: false, dragging: !touch, zoomSnap: 0.5, minZoom: 5, maxZoom: chosen.tiles ? 19 : 14 });
      const shown = map;
      leaflet.control.zoom({ zoomInTitle: "Приближи", zoomOutTitle: "Отдалечи" }).addTo(shown);
      shown.on("popupopen", (event) => event.popup.getElement()?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", "Затвори"));
      const marked = markers.map((item): Point => [item.lat, item.lng]);
      const points: Point[] = [...marked, ...lines.flatMap((line) => line.points)];
      const near = Number(spec.zoom) || (chosen.tiles ? 14 : 10);
      if (points.length > 1) shown.fitBounds(points as LatLngBoundsLiteral, { paddingTopLeft: [92, 44], paddingBottomRight: [40, 40], maxZoom: near });
      else shown.setView(points[0] || (point(spec.center) ?? [42.7, 25.4]), points.length ? near : 7);
      if (chosen.tiles) {
        const tiles = leaflet.tileLayer(chosen.tiles, { maxZoom: 19 });
        let came = 0;
        let lost = 0;
        tiles.on("tileload", () => {
          came += 1;
        });
        tiles.on("tileerror", () => {
          lost += 1;
          // One missing picture is a hole in the map. A silent address is a reason for our own base.
          if (came || lost < LOST_TILES || !open) return;
          tiles.remove();
          setBase(OWN);
          setProblem("Адресът с картата не отговаря, затова рисувам върху собствената основа.");
          void drawOwnBase(leaflet, shown, agentId, marked, alive);
        });
        tiles.addTo(shown);
      } else void drawOwnBase(leaflet, shown, agentId, marked, alive);
      lines.forEach((line) => {
        leaflet
          .polyline(line.points, { color: MARK, weight: 4, dashArray: line.note ? "8 8" : undefined })
          .addTo(shown)
          .bindPopup(words(line.label || "Маршрут", line.km ? `${line.km.toLocaleString("bg-BG")} км${line.note ? `, ${line.note}` : ""}` : line.note));
      });
      // Two names side by side do not lie over each other: the second one goes under its point.
      const named: Array<[number, number, number]> = [];
      markers.forEach((marker) => {
        const at = shown.latLngToContainerPoint([marker.lat, marker.lng]);
        const half = Math.min(112, marker.title.length * 4 + 10);
        const clash = named.some(([x, y, other]) => Math.abs(at.x - x) < half + other && Math.abs(at.y - y) < 30);
        if (!clash) named.push([at.x, at.y, half]);
        leaflet
          .circleMarker([marker.lat, marker.lng], { radius: 9, color: "#07080b", weight: 2, fillColor: MARK, fillOpacity: 1 })
          .addTo(shown)
          .bindPopup(words(marker.title, marker.popup, marker.note))
          .bindTooltip(words(marker.title), { permanent: markers.length <= 6, direction: clash ? "bottom" : "top", offset: [0, clash ? 8 : -8], className: "onyx-map-tip" });
      });
      window.setTimeout(() => open && shown.invalidateSize(), 80);
    })().catch(() => open && setProblem("Картата не можа да се отвори. Местата са изписани отдолу."));
    return () => {
      open = false;
      map?.remove();
    };
  }, [spec, markers, lines, agentId]);

  const missing = Array.isArray(spec.not_found) ? spec.not_found.map(String) : [];
  return (
    <div className="min-w-0 space-y-2">
      {/* Its own layer: the panes of the map would otherwise lie over the draft editor. */}
      <div className="relative isolate max-w-full overflow-hidden rounded-xl">
        <div ref={host} role="region" aria-label={String(spec.title || "Карта")} className="onyx-map h-72 w-full md:h-80" />
      </div>
      {problem ? <p className="text-amber-100">{problem}</p> : null}
      {missing.length ? <p className="text-amber-100">Не намерих: {missing.join(", ")}. Напиши града до името или координатите.</p> : null}
      {markers.length ? (
        <ul className="space-y-1">
          {markers.map((marker, index) => (
            <li key={index} className="prose-text rounded-xl bg-onyx-900 px-3 py-2">
              <span className="font-medium">{marker.title}</span>
              {marker.popup ? <span className="text-slate-300"> · {marker.popup}</span> : null}
              {marker.note ? <span className="block text-xs text-slate-400">{marker.note}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {lines.map((line, index) => (
        <p key={index} className="prose-text rounded-xl bg-onyx-900 px-3 py-2">
          <span className="font-medium">{line.label || "Маршрут"}</span>
          {line.km ? `: ${line.km.toLocaleString("bg-BG")} км` : ""}
          {line.note ? <span className="text-slate-400"> ({line.note})</span> : null}
        </p>
      ))}
      <p className="text-xs text-slate-400">
        {base.attribution}
        {base.tiles ? "" : " Улиците не са на нея."}
      </p>
    </div>
  );
}

export default function MapCard({ spec }: { spec: SurfaceRecord }) {
  return (
    <SurfaceCard title={String(spec.title || "Карта")}>
      <MapBody spec={spec} />
    </SurfaceCard>
  );
}
