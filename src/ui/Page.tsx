import type { ReactNode } from "react";
import { Globe } from "./Globe";
import { BackIcon } from "./icons";

interface Props {
  title: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  children: ReactNode;
  className?: string;
}

/** A menu page: ocean, a globe in the corner, and white cards on top. */
export function Page({ title, onBack, backLabel = "Back", children, className = "" }: Props) {
  return (
    <div className={`page ${className}`}>
      <div className="page-art"><Globe /></div>
      <main className="page-main">
        <header className="page-header">
          {onBack && (
            <button type="button" className="btn btn-icon" aria-label={backLabel} title={backLabel} onClick={onBack}>
              <BackIcon />
            </button>
          )}
          <h1 tabIndex={-1}>{title}</h1>
        </header>
        {children}
      </main>
    </div>
  );
}
