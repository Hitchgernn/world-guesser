import { useId, type Ref } from "react";
import { MAX_NAME_LENGTH } from "../shared/rules";

interface Props {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  inputRef?: Ref<HTMLInputElement>;
}

export function NicknameField({ value, onChange, error, hint, inputRef }: Props) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="field">
      <label htmlFor={id}>Nickname</label>
      <input
        id={id} ref={inputRef} className="text-input" value={value} maxLength={MAX_NAME_LENGTH} autoComplete="nickname"
        spellCheck={false} aria-invalid={!!error} aria-describedby={note ? `${id}-note` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {note && <p id={`${id}-note`} className={error ? "field-error" : "hint"} role={error ? "alert" : undefined}>{note}</p>}
    </div>
  );
}
