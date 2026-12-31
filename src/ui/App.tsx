import { useEffect, useRef } from "react";
import Home from "./Home";
import { JoinPage } from "./JoinForm";
import RoomPage from "./online/RoomPage";
import { listenForGestures } from "./sound/sound";
import { parseRoute, usePath } from "./router";
import SoloPage from "./solo/SoloPage";
import "./ui.css";
import "./game/game.css";

export default function App() {
  const path = usePath();
  const route = parseRoute(path);
  useEffect(() => listenForGestures(), []);

  // After a page change, start reading from the new heading unless something took the focus.
  const first = useRef(path);
  useEffect(() => {
    if (first.current === path) return;
    first.current = "";
    if (document.activeElement && document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>("h1[tabindex]")?.focus();
  }, [path]);

  switch (route.page) {
    case "solo":
      return <SoloPage playing={route.playing} />;
    case "join":
      return <JoinPage />;
    case "room":
      return <RoomPage key={route.code} code={route.code} />;
    default:
      return <Home />;
  }
}
