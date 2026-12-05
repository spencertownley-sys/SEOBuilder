import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIpFromHeaders, ipBucket, SESSION_DAYS, userFromSession, type User } from "@seobuilder/platform";

export const SESSION_COOKIE = "sb_session";

export async function currentUser(): Promise<User | null> {
  const jar = await cookies();
  return userFromSession(jar.get(SESSION_COOKIE)?.value);
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function setSessionCookie(token: string): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

/**
 * Rate-limit bucket for the client IP: the first X-Forwarded-For entry written by Railway's
 * edge (falling back to X-Real-IP), validated, with IPv6 grouped by /64. See
 * packages/platform/src/rate-limit.ts for why that header is trusted.
 */
export async function clientIp(): Promise<string> {
  return ipBucket(clientIpFromHeaders(await headers()));
}
