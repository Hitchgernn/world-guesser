import { DurableObject } from "cloudflare:workers";

export class Room extends DurableObject {}

export default {
  async fetch(): Promise<Response> {
    return Response.json({ error: "not built yet" }, { status: 501 });
  },
} satisfies ExportedHandler;
