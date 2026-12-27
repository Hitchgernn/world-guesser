import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "../shared/protocol";

/** Like Math.random, but not predictable. */
export const randomNumber = (): number => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

export const randomCode = (): string =>
  Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[Math.floor(randomNumber() * ROOM_CODE_ALPHABET.length)]).join("");
