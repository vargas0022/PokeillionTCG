import { handleStart } from "@/server/handlers";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

export function POST(req: Request): Promise<Response> {
  return handleStart(req);
}
