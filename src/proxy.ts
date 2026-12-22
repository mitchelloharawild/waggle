/**
 * Rate limits by client address, against guessing secrets (group ids, tag
 * tokens, API tokens) and floods. Kept in memory, per instance; see
 * src/lib/rate-limit.ts and docs/DEPLOYMENT.md. RATE_LIMIT_ENABLED=false turns
 * them off. Each limited procedure in a tRPC batch counts once.
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  clientIp,
  clientIpConfig,
  rateLimitEnabled,
  SlidingWindowRateLimiter,
  trpcProcedures,
  type RateLimitRule,
} from "@/lib/rate-limit";

const minute = 60_000;

/** Every matching rule applies. `match` returns the request's cost (0 = no match). */
const RULES: Array<{ match: (pathname: string) => number; rule: RateLimitRule }> = [
  // Tag pages, and the tag-token tRPC procedures behind them (Agent B): one per procedure.
  {
    match: (p) => (p.startsWith("/t/") ? 1 : trpcProcedures(p).filter((x) => x.startsWith("tags.")).length),
    rule: { name: "tag", limit: 30, windowMs: minute },
  },
  { match: (p) => (p.startsWith("/api/offline/") ? 1 : 0), rule: { name: "offline", limit: 90, windowMs: minute } },
  // Group import (creates a whole group from a file): expensive, so tight.
  {
    match: (p) => trpcProcedures(p).filter((x) => x === "groups.import").length,
    rule: { name: "import", limit: 10, windowMs: 10 * minute },
  },
  {
    match: (p) => trpcProcedures(p).filter((x) => x === "groups.create").length,
    rule: { name: "create", limit: 10, windowMs: 10 * minute },
  },
  { match: (p) => (p.startsWith("/api/photos") ? 1 : 0), rule: { name: "photos", limit: 300, windowMs: minute } },
  { match: (p) => (p.startsWith("/api/v1/") ? 1 : 0), rule: { name: "api", limit: 120, windowMs: minute } },
];

// One limiter per process; survives across requests (and HMR in dev).
const globalForLimiter = globalThis as unknown as { beekeepRateLimiter?: SlidingWindowRateLimiter };
const limiter = (globalForLimiter.beekeepRateLimiter ??= new SlidingWindowRateLimiter());

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const results = rateLimitEnabled()
    ? RULES.map((r) => ({ rule: r.rule, cost: r.match(pathname) }))
        .filter((r) => r.cost > 0)
        .map((r) => limiter.hit(r.rule, clientIp(request.headers, clientIpConfig()), Date.now(), r.cost))
    : [];
  const result = results.find((r) => !r.allowed) ?? results[0];
  if (!result) return NextResponse.next();

  const headers = {
    "RateLimit-Limit": String(result.limit),
    "RateLimit-Remaining": String(result.remaining),
  };

  if (!result.allowed) {
    const tooMany = { ...headers, "Retry-After": String(result.retryAfterSeconds), "Cache-Control": "no-store" };
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "RATE_LIMITED", retryAfterSeconds: result.retryAfterSeconds },
        { status: 429, headers: tooMany },
      );
    }
    return new NextResponse(`Too many requests. Try again in ${result.retryAfterSeconds} s.`, {
      status: 429,
      headers: { ...tooMany, "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const response = NextResponse.next();
  for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
  return response;
}

export const config = {
  matcher: ["/t/:path*", "/api/offline/:path*", "/api/photos/:path*", "/api/v1/:path*", "/api/trpc/:path*"],
};
