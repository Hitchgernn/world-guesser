import { useRef, useState } from "react";
import type { CreateRoomResponse } from "../shared/protocol";
import { Globe } from "./Globe";
import { NicknameField } from "./NicknameField";
import { currentPath, navigate } from "./router";
import { cleanName, loadNickname, saveNickname, takeSeat } from "./storage";

export default function Home() {
  const [name, setName] = useState(loadNickname);
  const [nameError, setNameError] = useState<string>();
  const [createError, setCreateError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);

  function changeName(value: string) {
    setName(value);
    setNameError(undefined);
    saveNickname(value);
  }

  async function createRoom() {
    const nickname = cleanName(name);
    if (!nickname) {
      setNameError("Enter a nickname first, so your friends know who you are.");
      nameInput.current?.focus();
      return;
    }
    setCreating(true);
    setCreateError(undefined);
    try {
      const response = await fetch("/api/rooms", { method: "POST" });
      if (!response.ok) throw new Error(`status ${response.status}`);
      const { code } = (await response.json()) as CreateRoomResponse;
      if (currentPath() !== "/") return;
      takeSeat(code, nickname);
      navigate(`/room/${code}`);
    } catch {
      setCreating(false);
      setCreateError("Could not create a room. Check your connection and try again.");
    }
  }

  return (
    <div className="page home">
      <div className="page-art"><Globe /></div>
      <main className="page-main">
        <h1 tabIndex={-1} className="home-title">World<br />Guesser</h1>
        <p className="home-lead">Find and name the countries of the world, alone or with friends.</p>
        <div className="card home-card">
          <NicknameField value={name} onChange={changeName} error={nameError} inputRef={nameInput} />
          <button type="button" className="btn btn-primary btn-big" onClick={() => navigate("/solo")}>Play solo</button>
          <div className="home-friends">
            <button type="button" className="btn btn-big" onClick={createRoom} disabled={creating}>
              {creating ? "Creating..." : "Create room"}
            </button>
            <button type="button" className="btn btn-big" onClick={() => navigate("/join")}>Join room</button>
          </div>
          {createError && <p className="field-error" role="alert">{createError}</p>}
        </div>
      </main>
    </div>
  );
}
