import { handleAuth } from "@/modules/auth/http";
export const runtime = "nodejs";
type Context = { params: Promise<{ action: string }> };
export async function GET(request: Request, context: Context) {
  return handleAuth(request, (await context.params).action);
}
export async function POST(request: Request, context: Context) {
  return handleAuth(request, (await context.params).action);
}
