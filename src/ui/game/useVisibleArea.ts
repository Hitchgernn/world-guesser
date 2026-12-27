import { useEffect, useRef } from "react";

/**
 * Fits an element to the part of the window that the on-screen keyboard leaves visible.
 * CSS units such as dvh do not shrink for the keyboard in most browsers.
 */
export function useVisibleArea() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      // While pinch-zoomed the visual viewport is smaller for another reason.
      if (!ref.current || viewport.scale > 1.01) return;
      ref.current.style.height = `${viewport.height}px`;
      ref.current.style.top = `${viewport.offsetTop}px`;
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);
  return ref;
}
