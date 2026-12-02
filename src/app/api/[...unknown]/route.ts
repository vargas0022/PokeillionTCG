import { handleNotFound } from "@/server/handlers";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

export function GET(): Promise<Response> {
  return handleNotFound();
}

export function POST(): Promise<Response> {
  return handleNotFound();
}

export function PUT(): Promise<Response> {
  return handleNotFound();
}

export function PATCH(): Promise<Response> {
  return handleNotFound();
}

export function DELETE(): Promise<Response> {
  return handleNotFound();
}
