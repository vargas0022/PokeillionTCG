import { API_HEADER, API_HEADER_VALUE } from "@/config/app";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const MAX_JSON_BYTES = 2048;
export const MAX_ANSWER_LENGTH = 64;
export const MAX_REJECTED_ATTEMPTS = 30;

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

export function hasAppHeader(req: Request): boolean {
  return req.headers.get(API_HEADER) === API_HEADER_VALUE;
}

export function isUuidV4(value: string): boolean {
  return UUID_V4.test(value);
}

async function readCappedBody(req: Request): Promise<Uint8Array | Response> {
  const declared = req.headers.get("content-length");
  if (declared && /^\d+$/.test(declared) && Number(declared) > MAX_JSON_BYTES) {
    return json({ error: "payload too large" }, 413);
  }
  const body = req.body;
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      const value = step.value;
      if (!value || value.byteLength === 0) continue;
      const room = MAX_JSON_BYTES + 1 - total;
      if (value.byteLength > room) {
        total += room;
        await reader.cancel();
        return json({ error: "payload too large" }, 413);
      }
      total += value.byteLength;
      chunks.push(value);
      if (total > MAX_JSON_BYTES) {
        await reader.cancel();
        return json({ error: "payload too large" }, 413);
      }
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return json({ error: "bad request" }, 400);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readJson(req: Request): Promise<Record<string, unknown> | Response> {
  const capped = await readCappedBody(req);
  if (isResponse(capped)) return capped;
  if (capped.byteLength > MAX_JSON_BYTES) return json({ error: "payload too large" }, 413);
  try {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(capped);
    const body = JSON.parse(text) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad request" }, 400);
    return body as Record<string, unknown>;
  } catch {
    return json({ error: "bad request" }, 400);
  }
}

export function asInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return undefined;
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
