import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { countryName, type Continent } from "../shared/countries";
import type { MapMark, WorldMapProps } from "../shared/map";
import type { Size, View } from "./frame";
import { buildGeometry, type MapGeometry, type MapShape, type Place } from "./geometry";
import { AMBIGUOUS, CIRCLE_RADIUS, circlesAt, needsCircle, pickAt, placeLabels, type Circle } from "./tiny";
import { useMapView } from "./useMapView";
import type { Shape } from "./world";

/** With more marks than this, icons and labels only appear where the country has room for them. */
const FEW_MARKS = 12;
const ROOM_FOR_ICON = 26;

const NO_MARKS: Readonly<Record<string, MapMark>> = {};

const ICONS: Partial<Record<MapMark, string>> = {
  correct: "M-4.5 .5 L-1.5 3.5 L4.5 -3",
  wrong: "M-3.5 -3.5 L3.5 3.5 M3.5 -3.5 L-3.5 3.5",
  missed: "M0 -5 L0 1 M0 4.5 L0 4.6",
};

interface Props extends WorldMapProps {
  world: Shape[];
  /** The continents in play, joined with commas. */
  continentKey: string;
}

export function MapView({ world, continentKey, marks = NO_MARKS, owners, onPick, focusId, showNames = false, onReady }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const size = useSize(rootRef);
  const geometry = useMemo(
    () => buildGeometry(world, continentKey.split(",") as Continent[]),
    [world, continentKey],
  );
  return (
    <div ref={rootRef} className="wm" data-testid="map">
      {size && (
        <MapCanvas geometry={geometry} size={size} {...{ marks, owners, onPick, focusId, showNames, onReady }} />
      )}
    </div>
  );
}

function useSize(ref: React.RefObject<HTMLDivElement | null>): Size | undefined {
  const [size, setSize] = useState<Size>();
  useLayoutEffect(() => {
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = ref.current!;
      if (width > 0 && height > 0)
        setSize((old) => (old?.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

interface CanvasProps {
  geometry: MapGeometry;
  size: Size;
  marks: Readonly<Record<string, MapMark>>;
  owners?: Readonly<Record<string, string>>;
  onPick?: (countryId: string) => void;
  focusId?: string;
  showNames: boolean;
  onReady?: () => void;
}

function MapCanvas({ geometry, size, marks, owners, onPick, focusId, showNames, onReady }: CanvasProps) {
  useEffect(() => onReady?.(), []);
  const svgRef = useRef<SVGSVGElement>(null);
  const landRef = useRef<SVGGElement>(null);
  const overlayRef = useRef<SVGGElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Ids drawn as circles and ids with room for an icon. Changes only when a threshold is crossed.
  const [detail, setDetail] = useState({ circles: "", icons: "" });
  const detailAt = useCallback(
    (k: number) => {
      const circles: string[] = [];
      const icons: string[] = [];
      const few = Object.keys(marks).length <= FEW_MARKS;
      for (const place of geometry.places.values()) {
        const mark = marks[place.id];
        if (needsCircle(place, k, mark)) circles.push(place.id);
        if (mark && (few || place.size * k >= ROOM_FOR_ICON)) icons.push(place.id);
      }
      return { circles: circles.join(), icons: icons.join() };
    },
    [geometry, marks],
  );

  const circlePlaces = useRef<Place[]>([]);
  const circlesNow = (view: View) => circlesAt(circlePlaces.current, view, size, marks);
  const arrange = (view: View) => placeOverlay(overlayRef.current, view, circlesNow(view));
  const show = (view: View) => {
    landRef.current?.setAttribute("transform", `translate(${view.x},${view.y})scale(${view.k})`);
    arrange(view);
    if (tooltipRef.current) tooltipRef.current.hidden = true;
    const next = detailAt(view.k);
    setDetail((old) => (old.circles === next.circles && old.icons === next.icons ? old : next));
  };
  const { view, zoomBy, zoomTo, canZoom, reset } = useMapView(svgRef, geometry, size, focusId, show);

  // Tells the player why a click on a crowded spot moved the map instead of counting as a guess.
  const [zoomHints, setZoomHints] = useState(0);
  useEffect(() => {
    if (zoomHints === 0) return;
    const timer = setTimeout(() => setZoomHints(0), 2500);
    return () => clearTimeout(timer);
  }, [zoomHints]);

  // New marks can need new circles; new circles need a position.
  useLayoutEffect(() => show(view.current), [detailAt]);
  useLayoutEffect(() => arrange(view.current));

  const circles = useMemo(() => new Set(detail.circles ? detail.circles.split(",") : []), [detail]);
  const icons = useMemo(() => new Set(detail.icons ? detail.icons.split(",") : []), [detail]);
  const placesOf = (ids: Iterable<string>) =>
    [...ids].map((id) => geometry.places.get(id)).filter((p): p is Place => p !== undefined);

  circlePlaces.current = useMemo(() => placesOf(circles), [circles, geometry]);

  // Marked countries are drawn last, so that neighbours do not cover their outline.
  const ordered = useMemo(() => {
    const rank = (s: MapShape) => {
      const mark = s.playable ? marks[s.id] : undefined;
      return mark === "highlight" ? 2 : mark ? 1 : 0;
    };
    return [...geometry.shapes].sort((a, b) => rank(a) - rank(b));
  }, [geometry, marks]);

  const hovered = useRef<Element>(null);
  const hover = (id: string | undefined, x = 0, y = 0) => {
    const element = id === undefined ? null : svgRef.current!.querySelector(`[data-country="${id}"]`);
    if (hovered.current !== element) {
      hovered.current?.removeAttribute("data-hover");
      if (onPick) element?.setAttribute("data-hover", "");
      hovered.current = element;
    }
    const tooltip = tooltipRef.current;
    if (!tooltip) return;
    tooltip.hidden = id === undefined;
    if (id === undefined) return;
    tooltip.textContent = countryName(id);
    const half = tooltip.offsetWidth / 2 + 6;
    const left = Math.max(half, Math.min(size.width - half, x));
    const top = y < 50 ? y + 24 : y - tooltip.offsetHeight - 14;
    tooltip.style.transform = `translate(${left}px, ${top}px) translateX(-50%)`;
  };

  const countryAt = (event: { clientX: number; clientY: number; target: EventTarget }, touch: boolean) => {
    const box = svgRef.current!.getBoundingClientRect();
    // Circles lie on top of the land, so look at everything under the point.
    const stack = document.elementsFromPoint?.(event.clientX, event.clientY) ?? [event.target as Element];
    const shapeId = stack.find((e) => e.hasAttribute("data-shape"))?.getAttribute("data-shape") ?? undefined;
    const place = shapeId === undefined ? undefined : geometry.places.get(shapeId);
    const shape = place && { id: place.id, pixels: place.size * view.current.k };
    const point = { x: event.clientX - box.left, y: event.clientY - box.top };
    const found = pickAt(point, circlesNow(view.current), shape, touch, onPick !== undefined && canZoom());
    return { ...point, id: found === AMBIGUOUS ? undefined : found, ambiguous: found === AMBIGUOUS };
  };

  // Own tap detection: browsers disagree on whether a slightly moving finger makes a click.
  const press = useRef<{ x: number; y: number; id: number }>(null);
  const isTap = (event: PointerEvent) => {
    const p = press.current;
    const slop = event.pointerType === "mouse" ? 5 : 12;
    return p?.id === event.pointerId && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= slop;
  };
  const onPointerDown = (event: PointerEvent) => {
    const single = event.isPrimary && event.button === 0;
    press.current = single ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (press.current && !isTap(event)) press.current = null;
    if (event.pointerType !== "mouse") return;
    if (event.buttons) return hover(undefined);
    const { id, x, y } = countryAt(event, false);
    hover(id, x, y);
  };
  const onPointerUp = (event: PointerEvent) => {
    const tap = isTap(event);
    press.current = null;
    if (!tap) return;
    const { id, x, y, ambiguous } = countryAt(event, event.pointerType !== "mouse");
    if (ambiguous) {
      zoomTo({ x, y });
      setZoomHints((n) => n + 1);
      return;
    }
    setZoomHints(0);
    if (event.pointerType !== "mouse" && showNames) hover(id, x, y);
    if (id !== undefined) onPick?.(id);
  };
  const cancelPress = () => {
    press.current = null;
  };

  const overlay = placesOf(new Set([...circles, ...icons]));
  // Circles of marked countries go on top, the highlighted one last.
  const order = (p: Place) => (marks[p.id] === "highlight" ? 2 : marks[p.id] ? 1 : 0);
  overlay.sort((a, b) => order(a) - order(b));

  return (
    <>
      <svg
        ref={svgRef}
        className="wm-svg"
        data-pickable={onPick ? "" : undefined}
        data-pale={owners ? "" : undefined}
        width={size.width}
        height={size.height}
        role="img"
        aria-label="Map"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={cancelPress}
        onPointerLeave={(event) => {
          cancelPress();
          if (event.pointerType === "mouse") hover(undefined);
        }}
        onClick={(event) => {
          // Clicks made by scripts and assistive tools come without pointer events.
          if (event.detail !== 0) return;
          const id = (event.target as Element).closest("[data-country]")?.getAttribute("data-country");
          if (id) onPick?.(id);
        }}
      >
        <g ref={landRef}>
          {ordered.map((shape) => (
            <Land
              key={shape.id}
              shape={shape}
              mark={shape.playable ? marks[shape.id] : undefined}
              owner={owners?.[shape.id]}
              circled={circles.has(shape.id)}
            />
          ))}
        </g>
        <g ref={overlayRef}>
          {overlay.map((place) => {
            const mark = marks[place.id];
            const icon = mark && ICONS[mark];
            const circled = circles.has(place.id);
            if (!circled && !icon) return null;
            return (
              <g
                key={place.id}
                className={circled ? "wm-circle" : "wm-icon"}
                data-x={place.x}
                data-y={place.y}
                data-country={circled ? place.id : undefined}
                data-mark={mark}
              >
                {circled && mark === "highlight" && <circle className="wm-ping" r={CIRCLE_RADIUS + 2} />}
                <circle className="wm-ring" r={circled ? CIRCLE_RADIUS : 9} style={{ fill: owners?.[place.id] }} />
                {icon && <path className="wm-glyph" d={icon} />}
              </g>
            );
          })}
          {showNames &&
            overlay
              .filter((p) => marks[p.id] && icons.has(p.id))
              .map((p) => (
                <text key={`${p.id}-name`} className="wm-label" data-x={p.x} data-y={p.y}>
                  {countryName(p.id)}
                </text>
              ))}
        </g>
      </svg>
      {showNames && <div ref={tooltipRef} className="wm-tooltip" hidden />}
      <p className="wm-hint" role="status">{zoomHints > 0 && onPick ? "Zoomed in. Pick again" : ""}</p>
      <div className="wm-controls">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(2)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(0.5)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg>
        </button>
        <button type="button" aria-label="Reset view" onClick={reset}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5" /></svg>
        </button>
      </div>
    </>
  );
}

const Land = memo(function Land(
  { shape, mark, owner, circled }: { shape: MapShape; mark?: MapMark; owner?: string; circled: boolean },
) {
  const { id, d, color, playable } = shape;
  if (!playable) return <path className="wm-land" d={d} />;
  return (
    <path
      className="wm-land"
      d={d}
      style={{ fill: mark ? owner : `var(--land-${color! + 1})` }}
      data-shape={id}
      data-country={circled ? undefined : id}
      data-mark={mark}
    />
  );
});

/** Moves circles, icons, and labels to their place on the screen at constant size. */
function placeOverlay(overlay: SVGGElement | null, { k, x, y }: View, circles: readonly Circle[]): void {
  if (!overlay) return;
  const radius = new Map(circles.map((c) => [c.id, c.r]));
  const labels: { element: SVGElement; x: number; y: number; width: number }[] = [];
  for (const element of overlay.children as Iterable<Element> as Iterable<SVGElement>) {
    const sx = Number(element.dataset.x) * k + x;
    const sy = Number(element.dataset.y) * k + y;
    if (element.tagName === "text")
      labels.push({ element, x: sx, y: sy, width: element.textContent!.length * 8 });
    else {
      element.setAttribute("transform", `translate(${sx},${sy})`);
      const r = radius.get(element.dataset.country ?? "");
      if (r !== undefined) element.querySelector(".wm-ring")!.setAttribute("r", String(r));
    }
  }
  placeLabels(labels).forEach((dy, i) => {
    const label = labels[i]!;
    label.element.setAttribute("visibility", dy === undefined ? "hidden" : "visible");
    label.element.setAttribute("transform", `translate(${label.x},${label.y + (dy ?? 0)})`);
  });
}
