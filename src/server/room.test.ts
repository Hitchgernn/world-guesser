import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

it("runs in the Workers runtime", async () => {
  const response = await exports.default.fetch("https://example.com/api/rooms");
  expect(response.status).toBe(501);
});
