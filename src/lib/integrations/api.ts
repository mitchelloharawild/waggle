/** Helpers for the REST routes (src/app/api/v1). Errors are `{ "error": { "code", "message" } }`. */
import { ZodError, z } from "zod";
import type { Group } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { authenticateBearer } from "@/lib/integrations/tokens";
import "@/lib/integrations/listeners";

/** An error that becomes a JSON error response. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string,
    public readonly headers?: Record<string, string>,
  ) {
    super(message ?? code);
  }
}

const MESSAGES: Record<string, string> = {
  TOKEN_MISSING: "Send an API token as `Authorization: Bearer <token>`.",
  TOKEN_INVALID: "The API token is invalid or has been revoked.",
  TOKEN_GROUP_MISMATCH: "This API token belongs to a different group.",
  COLONY_NOT_FOUND: "No such colony in this group.",
  COLONY_ENDED: "The colony has ended.",
  QUESTION_NOT_FOUND: "This hive type has no question with that key.",
  ANSWER_INVALID: "An answer does not fit its question.",
  TIME_OUT_OF_RANGE: "Times must be within the last year.",
  MEMBER_NOT_FOUND: "No member with that id or name.",
  MEMBER_AMBIGUOUS: "Several members have that name. Use an id.",
  CURSOR_NOT_FOUND: "The cursor is not from this list.",
  ID_TAKEN: "That id is already used.",
  INVALID_JSON: "The request body is not valid JSON.",
  VALIDATION_FAILED: "The request body is invalid.",
  LENGTH_REQUIRED: "Send the Content-Length header.",
  PHOTO_INVALID: "The file is not a JPEG, PNG or WebP picture.",
  PHOTO_TOO_LARGE: "The photo is too large.",
  PHOTOS_FULL: "This record has as many photos as it can hold.",
  GROUP_PHOTOS_FULL: "The group has used all its space for photos.",
  PHOTOS_OFF: "Photos are turned off on this server.",
  PHOTOS_EXPORT_LIMIT: "The group has too many photos for one file.",
  RECORD_MISSING: "The record this photo belongs to does not exist.",
  METHOD_NOT_ALLOWED: "Method not allowed.",
};

const STATUS: Record<DomainError["code"], number> = {
  NOT_FOUND: 404,
  BAD_REQUEST: 400,
  FORBIDDEN: 403,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
};

/** JSON response with no caching. */
export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store");
  return Response.json(data, { ...init, headers });
}

/** The standard error response. */
export function errorResponse(status: number, code: string, message?: string, headers?: Record<string, string>) {
  return json({ error: { code, message: message ?? MESSAGES[code] ?? code } }, { status, headers });
}

/** Run a handler, turning ApiError / DomainError / ZodError into JSON errors. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) return errorResponse(err.status, err.code, err.message === err.code ? undefined : err.message, err.headers);
    if (err instanceof DomainError) return errorResponse(STATUS[err.code], err.reason);
    if (err instanceof ZodError) {
      const issue = err.issues[0];
      const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
      return errorResponse(400, "VALIDATION_FAILED", `${where}${issue?.message ?? "invalid"}`);
    }
    console.error("[api] unhandled error", err);
    return errorResponse(500, "INTERNAL_ERROR", "Internal server error.");
  }
}

/**
 * Authenticate the bearer token and check it belongs to the group in the
 * path. 401 for a missing/invalid token, 403 for another group's token.
 */
export async function requireApiGroup(request: Request, gid: string): Promise<Group> {
  const auth = await authenticateBearer(request.headers.get("authorization"));
  if (!auth.ok) throw new ApiError(401, auth.reason, undefined, { "WWW-Authenticate": 'Bearer realm="beekeep"' });
  if (auth.group.id !== gid) throw new ApiError(403, "TOKEN_GROUP_MISMATCH");
  return auth.group;
}

/** Parse an optional JSON body: empty → {}, invalid → 400 INVALID_JSON, then validate with `schema`. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  const text = await request.text();
  let value: unknown = {};
  if (text.trim()) {
    try {
      value = JSON.parse(text);
    } catch {
      throw new ApiError(400, "INVALID_JSON");
    }
  }
  return schema.parse(value);
}
