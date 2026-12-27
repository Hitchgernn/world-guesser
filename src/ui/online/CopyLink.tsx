import { useEffect, useRef, useState } from "react";
import { CheckIcon, LinkIcon } from "../icons";

export function CopyLink({ code }: { code: string }) {
  const link = `${location.origin}/room/${code}`;
  const canShare = typeof navigator.share === "function" && !!window.matchMedia?.("(pointer: coarse)").matches;
  const [state, setState] = useState<"idle" | "copied" | "blocked">("idle");
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state === "blocked") field.current?.select();
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [state]);

  async function share() {
    if (canShare) {
      try {
        await navigator.share({ title: "World Guesser", text: `Join my room ${code}`, url: link });
        return;
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setState("copied");
    } catch {
      setState("blocked");
    }
  }

  return (
    <div className="copy-link">
      <button type="button" className="btn" onClick={share}>
        {state === "copied" ? <CheckIcon size={20} /> : <LinkIcon size={20} />}
        {state === "copied" ? "Link copied" : canShare ? "Share link" : "Copy link"}
      </button>
      <span className="sr-only" role="status">{state === "copied" ? "Link copied" : ""}</span>
      {state === "blocked" && (
        <label className="copy-fallback">
          Copy this link yourself:
          <input ref={field} className="text-input" readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
      )}
    </div>
  );
}
