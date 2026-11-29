import { getUser, verifyRequestOrigin } from "@netlify/identity";
import type { Context } from "@netlify/functions";

export async function requireAdmin(
  request: Request,
  context: Context,
): Promise<{ id: string; email: string | null } | Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    try {
      verifyRequestOrigin(request);
    } catch {
      return new Response("来源校验失败", { status: 403 });
    }
  }

  const user = await getUser();
  if (!user) return new Response("未登录", { status: 401 });

  const configuredEmail = process.env.ADMIN_EMAIL;
  const isAdmin =
    user.roles?.includes("admin") ||
    Boolean(configuredEmail && user.email?.toLowerCase() === configuredEmail.toLowerCase());

  if (!isAdmin) return new Response("无管理员权限", { status: 403 });
  void context;
  return { id: user.id, email: user.email ?? null };
}
