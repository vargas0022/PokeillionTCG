import { handleNotFound } from "@/server/handlers";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

export function GET(): Response {
  return handleNotFound();
}

export function POST(): Response {
  return handleNotFound();
}

export function PUT(): Response {
  return handleNotFound();
}

export function PATCH(): Response {
  return handleNotFound();
}

export function DELETE(): Response {
  return handleNotFound();
}
