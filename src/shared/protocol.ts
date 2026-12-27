import type { GuessResult, Settings } from "./rules";

/*
 * HTTP:
 *   POST /api/rooms            -> 201 CreateRoomResponse
 *   GET  /api/rooms/:code      -> 200 RoomInfoResponse (exists is false for unknown rooms)
 *   GET  /api/rooms/:code/ws   -> WebSocket. The client sends "join" first.
 *
 * WebSocket messages are JSON, except the text "ping", answered with "pong".
 * After any change the server sends every player a full, personal RoomView,
 * so the client only has to render the latest one.
 */

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 4;
export const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z]{4}$/;

export interface CreateRoomResponse {
  code: string;
}
export interface RoomInfoResponse {
  exists: boolean;
  phase?: Phase;
  playerCount?: number;
}

export type ClientMessage =
  /** `token` is a random secret kept by the browser. The same token gets the same seat back. */
  | { type: "join"; name: string; token: string }
  /** Host only, in the lobby or after a game. */
  | { type: "settings"; settings: Settings }
  /** Host only. Also starts a rematch from the finished phase. */
  | { type: "start" }
  /** `round` is RoundView.number, so late guesses for an earlier round are dropped. */
  | { type: "guess"; round: number; value: string }
  | { type: "skip"; round: number }
  /** Gives up the seat for good, unlike a lost connection. */
  | { type: "leave" };

export type ErrorCode =
  | "room-not-found"
  | "room-full"
  | "game-in-progress"
  | "bad-name"
  | "not-host"
  | "need-players"
  | "bad-message";

export type ServerMessage =
  | { type: "state"; view: RoomView }
  /** Sent only to the player who guessed, before the new state. */
  | { type: "result"; round: number; result: GuessResult; guessId?: string }
  | { type: "error"; code: ErrorCode; message: string };

export type Phase = "lobby" | "playing" | "reveal" | "finished";

export interface PlayerView {
  id: string;
  name: string;
  /** Index from 0 to 7 into the UI's player colors. */
  color: number;
  /** Includes the current round from its reveal on, in the letters mode at once. Without sudden death points. */
  score: number;
  connected: boolean;
  isHost: boolean;
  /** Finished the current round. Does not say whether they were right. */
  done: boolean;
  /** False for players who only watch the current sudden death round. */
  playing: boolean;
}

export interface RoundView {
  /** Counts up from 1 and keeps counting through sudden death. */
  number: number;
  /** Rounds in the normal game. */
  total: number;
  suddenDeath: boolean;
  /**
   * Find mode gives the name to look for; name mode gives the shape to highlight; letters mode
   * gives the letter and how many countries there are to find.
   */
  prompt:
    | { mode: "find"; name: string }
    | { mode: "name"; countryId: string }
    | { mode: "letters"; letter: string; total: number };
  /** Letters mode: the countries taken so far, oldest first. Everybody sees them at once. */
  claims?: ClaimView[];
  /** Server time in ms when the round ends. */
  endsAt: number;
}

/** A country belongs to the first player who names it. Keeps the name of a player who has left. */
export interface ClaimView {
  countryId: string;
  playerId: string;
  name: string;
  color: number;
}

/** Your own progress in the current round. */
export interface MyTurnView {
  wrong: string[];
  done: boolean;
  correct: boolean;
  points: number;
  /** Letters mode: the countries this player was the first to name. */
  found?: string[];
}

export interface RevealView {
  /** Null in the letters mode, which has several answers. */
  countryId: string | null;
  /** All answers: one country, or every country with the letter. */
  answers: string[];
  /** Server time in ms when the next round starts. */
  endsAt: number;
  results: { playerId: string; points: number; correct: boolean; wrong: string[] }[];
}

export interface RoomView {
  code: string;
  phase: Phase;
  settings: Settings;
  you: string;
  players: PlayerView[];
  /** Set while playing and during the reveal. */
  round: RoundView | null;
  /** Set while playing and during the reveal, null when only watching. */
  myTurn: MyTurnView | null;
  /** Set during the reveal only. */
  reveal: RevealView | null;
  /** Set when finished. More than one id means a shared win. */
  champions: string[];
  /** Server time in ms when this was sent, to correct for a wrong local clock. */
  serverNow: number;
}
