import { describe, expect, it } from "vitest";
import { readJson } from "@/server/http";

describe("readJson", () => {
  it("cancels a chunked body once it passes 2048 UTF-8 bytes", async () => {
    let pulls = 0;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls > 8) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode("x".repeat(700)));
      },
    });
    const request = new Request("http://localhost/api/start", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    const result = await readJson(request);
    expect(result).toBeInstanceOf(Response);
    const response = result as Response;
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "payload too large" });
    expect(pulls).toBeLessThan(8);
  });

  it("counts UTF-8 bytes rather than UTF-16 code units", async () => {
    const payload = `{"a":"${"é".repeat(1100)}"}`;
    expect(payload.length).toBeLessThan(2048);
    expect(new TextEncoder().encode(payload).byteLength).toBeGreaterThan(2048);
    const request = new Request("http://localhost/api/start", {
      method: "POST",
      body: payload,
      headers: { "content-length": "" },
    });
    const result = await readJson(request);
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(413);
  });
});
