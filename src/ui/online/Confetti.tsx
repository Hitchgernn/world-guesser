import type { CSSProperties } from "react";

/** One short fall of paper pieces in the land colors. Hidden by CSS with reduced motion. */
export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => {
        const style = {
          left: `${(i * 37) % 100}%`,
          background: `var(--land-${(i % 6) + 1})`,
          animationDelay: `${((i * 53) % 90) / 100}s`,
          animationDuration: `${2.4 + ((i * 29) % 14) / 10}s`,
          "--drift": `${((i * 71) % 120) - 60}px`,
        } as CSSProperties;
        return <i key={i} style={style} />;
      })}
    </div>
  );
}
