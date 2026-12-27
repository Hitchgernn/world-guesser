import { useId, useRef, useState, type FormEvent } from "react";
import { ROOM_CODE_LENGTH, ROOM_CODE_PATTERN } from "../shared/protocol";
import { NicknameField } from "./NicknameField";
import { Page } from "./Page";
import { navigate, up } from "./router";
import { cleanName, loadNickname, saveNickname, takeSeat } from "./storage";

/** Accepts a typed code, or a whole pasted share link. */
export function readCode(text: string): string {
  const fromLink = /\/room\/([a-z]+)/i.exec(text)?.[1];
  return (fromLink ?? text).toUpperCase().replace(/[^A-Z]/g, "").slice(0, ROOM_CODE_LENGTH);
}

interface Props {
  initialCode?: string;
  error?: string;
  onJoin: (code: string, name: string) => void;
}

export function JoinForm({ initialCode = "", error, onJoin }: Props) {
  const id = useId();
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(loadNickname);
  const [codeError, setCodeError] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  const codeInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const nickname = cleanName(name);
    const codeOk = ROOM_CODE_PATTERN.test(code);
    setCodeError(codeOk ? undefined : "A room code has 4 letters, without I or O.");
    setNameError(nickname ? undefined : "Enter a nickname.");
    if (!codeOk) codeInput.current?.focus();
    else if (!nickname) nameInput.current?.focus();
    else {
      saveNickname(nickname);
      onJoin(code, nickname);
    }
  }

  return (
    <Page title="Join a room" onBack={() => up("/")} backLabel="Back to start" className="page-narrow">
      <form className="card form" onSubmit={submit} noValidate>
        {error && <p className="notice notice-bad" role="alert">{error}</p>}
        <div className="field">
          <label htmlFor={id}>Room code</label>
          <input
            id={id} ref={codeInput} className="text-input code-input" value={code} autoComplete="off" autoCorrect="off"
            autoCapitalize="characters" spellCheck={false} autoFocus={!initialCode} aria-invalid={!!codeError}
            aria-describedby={`${id}-note`}
            onChange={(e) => {
              setCode(readCode(e.target.value));
              setCodeError(undefined);
            }}
          />
          <p id={`${id}-note`} className={codeError ? "field-error" : "hint"} role={codeError ? "alert" : undefined}>
            {codeError ?? "The 4 letters your friend sees in the room."}
          </p>
        </div>
        <NicknameField
          value={name} error={nameError} inputRef={nameInput}
          onChange={(value) => {
            setName(value);
            setNameError(undefined);
          }}
        />
        <button type="submit" className="btn btn-primary btn-big">Join room</button>
      </form>
    </Page>
  );
}

export function JoinPage() {
  return (
    <JoinForm
      onJoin={(code, name) => {
        takeSeat(code, name);
        navigate(`/room/${code}`, { replace: true });
      }}
    />
  );
}
