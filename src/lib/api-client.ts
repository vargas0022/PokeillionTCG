import { API_HEADER, API_HEADER_VALUE } from "@/config/app";
import { getPlayerId } from "@/lib/player";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function api<T>(method: "GET" | "POST", path: string, body?: Record<string, unknown>): Promise<T> {
  const player = getPlayerId();
  const url = new URL(path, window.location.origin);
  const headers: Record<string, string> = { [API_HEADER]: API_HEADER_VALUE };
  let payload: string | undefined;
  if (method === "GET") {
    url.searchParams.set("player", player);
  } else {
    headers["content-type"] = "application/json";
    payload = JSON.stringify({ player, ...body });
  }
  let response: Response;
  try {
    response = await fetch(url, { method, headers, body: payload, cache: "no-store" });
  } catch {
    throw new ApiError("The table is quiet. Check your connection and try again.", 0);
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (response.status === 409) {
    window.location.reload();
    throw new ApiError("A new day started. Reload.", 409);
  }
  if (!response.ok) {
    throw new ApiError(data.error || "The table did not answer. Try again.", response.status);
  }
  return data as T;
}
