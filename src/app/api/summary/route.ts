import { handleSummary } from "@/server/handlers";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

export function GET(req: Request): Promise<Response> {
  return handleSummary(req);
}
