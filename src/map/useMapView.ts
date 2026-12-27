import { select } from "d3-selection";
import { zoom as d3Zoom, zoomIdentity, type D3ZoomEvent } from "d3-zoom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { centerOn, fitBox, focusView, grow, interpolateView, MAX_SCALE, type Size, type View } from "./frame";
import type { MapGeometry } from "./geometry";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Zoom, pan, and animated moves. The current view lives in a ref and reaches the DOM through
 * `onView`, so React does not render while the map moves.
 */
export function useMapView(
  svgRef: RefObject<SVGSVGElement | null>,
  geometry: MapGeometry,
  size: Size,
  focusId: string | undefined,
  onView: (view: View) => void,
) {
  const view = useRef<View>({ k: 1, x: 0, y: 0 });
  const stopAnimation = useRef(() => {});
  /** True once the player has moved the map away from where we put it. */
  const moved = useRef(false);
  const shown = useRef<{ geometry: MapGeometry; size: Size }>(undefined);
  const onViewRef = useRef(onView);
  onViewRef.current = onView;

  const zoom = useMemo(
    () =>
      d3Zoom<SVGSVGElement, unknown>()
        .on("start", (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
          if (event.sourceEvent) stopAnimation.current();
        })
        .on("zoom", (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
          if (event.sourceEvent) moved.current = true;
          const { k, x, y } = event.transform;
          view.current = { k, x, y };
          onViewRef.current(view.current);
        }),
    [],
  );

  const jump = useCallback(
    (to: View) => {
      if (svgRef.current)
        select(svgRef.current).call(zoom.transform, zoomIdentity.translate(to.x, to.y).scale(to.k));
    },
    [svgRef, zoom],
  );

  const animate = useCallback(
    (to: View, duration: number) => {
      stopAnimation.current();
      if (reducedMotion()) return jump(to);
      const at = interpolateView(view.current, to, size);
      const start = performance.now();
      let frame = requestAnimationFrame(function step(now) {
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        jump(at(t * t * (3 - 2 * t)));
        if (t < 1) frame = requestAnimationFrame(step);
      });
      stopAnimation.current = () => cancelAnimationFrame(frame);
    },
    [jump, size],
  );

  /** Keeps a view inside the limits that also hold for zooming and panning by hand. */
  const limit = useCallback(
    (to: View): View =>
      zoom.constrain()(
        zoomIdentity.translate(to.x, to.y).scale(to.k),
        [[0, 0], [size.width, size.height]],
        zoom.translateExtent(),
      ),
    [zoom, size],
  );

  const home = useCallback(() => fitBox(geometry.frame, size), [geometry, size]);
  const goal = useCallback((): View => {
    const place = focusId === undefined ? undefined : geometry.places.get(focusId);
    return place ? limit(focusView(place.body, place.context, geometry.frame, size)) : home();
  }, [focusId, geometry, size, home, limit]);

  useEffect(() => {
    const svg = select(svgRef.current!);
    svg.call(zoom);
    return () => {
      stopAnimation.current();
      svg.on(".zoom", null);
    };
  }, [svgRef, zoom]);

  // Set the limits, then put the map in place when it is new or its size changed.
  useLayoutEffect(() => {
    const area = grow(geometry.frame, 0.08);
    zoom
      .extent([[0, 0], [size.width, size.height]])
      .scaleExtent([home().k, Math.max(MAX_SCALE, home().k)])
      .translateExtent([[area.x0, area.y0], [area.x1, area.y1]]);
    zoom.duration(reducedMotion() ? 0 : 250);
    const before = shown.current;
    shown.current = { geometry, size };
    if (before?.geometry !== geometry) {
      stopAnimation.current();
      moved.current = false;
      jump(home());
    } else if (before.size !== size) {
      stopAnimation.current();
      const { k, x, y } = view.current;
      const middle = [(before.size.width / 2 - x) / k, (before.size.height / 2 - y) / k] as const;
      jump(moved.current ? limit(centerOn(middle[0], middle[1], Math.max(k, home().k), size)) : goal());
    }
  }, [geometry, size, zoom, home, goal, jump, limit]);

  // Only a new country or a new map moves the view, not a resize.
  const latest = useRef({ goal, animate });
  latest.current = { goal, animate };
  const focused = useRef<string>(undefined);
  useEffect(() => {
    if (focusId === undefined && focused.current === undefined) return;
    focused.current = focusId;
    moved.current = false;
    latest.current.animate(latest.current.goal(), 900);
  }, [focusId, geometry]);

  const zoomBy = (factor: number) => {
    const [min, max] = zoom.scaleExtent();
    const { k, x, y } = view.current;
    const next = Math.min(max, Math.max(min, k * factor));
    moved.current = true;
    animate(limit(centerOn((size.width / 2 - x) / k, (size.height / 2 - y) / k, next, size)), 250);
  };
  const canZoom = () => view.current.k < zoom.scaleExtent()[1] * 0.99;
  /** Zooms in on a screen point and brings it to the middle. */
  const zoomTo = (point: { x: number; y: number }) => {
    const { k, x, y } = view.current;
    moved.current = true;
    const next = Math.min(zoom.scaleExtent()[1], k * 3);
    animate(limit(centerOn((point.x - x) / k, (point.y - y) / k, next, size)), 350);
  };
  const reset = () => {
    moved.current = false;
    animate(goal(), 500);
  };
  return { view, zoomBy, zoomTo, canZoom, reset };
}
