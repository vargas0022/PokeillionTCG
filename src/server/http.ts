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

export async function readJson(req: Request): Promise<Record<string, unknown> | Response> {
  const declared = req.headers.get("content-length");
  if (declared && Number(declared) > MAX_JSON_BYTES) return json({ error: "payload too large" }, 413);
  let text = "";
  try {
    text = await req.text();
  } catch {
    return json({ error: "bad request" }, 400);
  }
  if (text.length > MAX_JSON_BYTES) return json({ error: "payload too large" }, 413);
  try {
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
