import { ROOM_CODE_PATTERN, type CreateRoomResponse } from "../shared/protocol";
import { randomCode } from "./random";
import type { Room } from "./room";

export { Room } from "./room";

const MAX_CODE_ATTEMPTS = 20;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const [, api, rooms, rawCode, ws, ...rest] = url.pathname.split("/");
    if (api !== "api" || rooms !== "rooms" || rest.length > 0) return fail(404, "Not found");

    if (rawCode === undefined) {
      return request.method === "POST" ? createRoom(env) : wrongMethod("POST");
    }

    const code = rawCode.toUpperCase();
    if (!ROOM_CODE_PATTERN.test(code) || (ws !== undefined && ws !== "ws")) return fail(404, "Not found");
    if (request.method !== "GET") return wrongMethod("GET");
    const room = roomFor(env, code);
    if (ws === undefined) return Response.json(await room.info(), { headers: { "Cache-Control": "no-store" } });

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return fail(426, "Expected a WebSocket", { Upgrade: "websocket" });
    }
    if (!isSameOrigin(request, url)) return fail(403, "Wrong origin");
    return room.fetch(request);
  },
} satisfies ExportedHandler<Env>;

/** The generated type of the binding does not know the class. */
const roomFor = (env: Env, code: string) => (env.ROOMS as DurableObjectNamespace<Room>).getByName(code);

async function createRoom(env: Env): Promise<Response> {
  for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
    const code = randomCode();
    if (await roomFor(env, code).create(code)) {
      return Response.json({ code } satisfies CreateRoomResponse, { status: 201 });
    }
  }
  return fail(503, "No free room code found");
}

/** Browsers always send Origin, so other websites cannot open sockets here. */
function isSameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get("Origin");
  return origin === null || (URL.canParse(origin) && new URL(origin).host === url.host);
}

const fail = (status: number, error: string, headers?: HeadersInit): Response =>
  Response.json({ error }, { status, headers });

const wrongMethod = (allow: string): Response => fail(405, "Method not allowed", { Allow: allow });
