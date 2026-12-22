"use client";

/** The current group, for everything under /groups/{groupId}. */
import { TRPCClientError } from "@trpc/client";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useMemo } from "react";
import { useHive } from "@/lib/client/hive-store";
import { getActor } from "@/lib/client/local-groups";
import { isNetworkError } from "@/lib/client/network-error";
import type { AppRouter } from "@/trpc/routers/_app";

const GroupIdContext = createContext<string | null>(null);

/** Provides the current group id to the group pages. */
export function GroupProvider({ groupId, children }: { groupId: string; children: React.ReactNode }) {
  return <GroupIdContext.Provider value={groupId}>{children}</GroupIdContext.Provider>;
}

/** The current group's id (throws outside a GroupProvider). */
export function useGroupId(): string {
  const id = useContext(GroupIdContext);
  if (!id) throw new Error("useGroupId() must be used inside <GroupProvider>");
  return id;
}

/** The current group with its members. */
export function useGroup() {
  const { data } = useHive();
  return useMemo(() => ({ ...data.group, members: data.members }), [data]);
}

/** A group member as returned by groups.get. */
export type GroupMember = ReturnType<typeof useGroup>["members"][number];

/** Returns `() => actor` for mutation inputs (reads localStorage at call time). */
export function useActor() {
  const groupId = useGroupId();
  return useCallback(() => getActor(groupId), [groupId]);
}

/** Stable machine-readable reason of a tRPC error (e.g. "PIN_INVALID"), or null. */
export function errorReason(e: unknown): string | null {
  if (e instanceof TRPCClientError) {
    const data = (e as TRPCClientError<AppRouter>).data;
    return data?.reason ?? (data?.code === "BAD_REQUEST" ? "BAD_REQUEST" : null);
  }
  return null;
}

/** `data.retryAfterSeconds` of a tRPC error (set with PIN_LOCKED), or null. */
export function errorRetryAfter(e: unknown): number | null {
  const data = (e as { data?: { retryAfterSeconds?: number | null } } | null)?.data;
  return typeof data?.retryAfterSeconds === "number" ? data.retryAfterSeconds : null;
}

/** "45 s" / "3 min" for a lockout message. */
export function formatWait(seconds: number): string {
  return seconds < 90 ? `${Math.max(1, Math.round(seconds))} s` : `${Math.ceil(seconds / 60)} min`;
}

/** Translate a tRPC error into a user-facing message. */
export function useErrorMessage() {
  const t = useTranslations("group.errors");
  const th = useTranslations("hive.errors");
  const tc = useTranslations("common.errors");
  return useCallback(
    (e: unknown) => {
      const reason = errorReason(e);
      if (reason === "PIN_LOCKED") return t("PIN_LOCKED", { wait: formatWait(errorRetryAfter(e) ?? 60) });
      if (reason && t.has(reason as never)) return t(reason as never);
      if (reason && th.has(reason as never)) return th(reason as never);
      return isNetworkError(e) ? tc("offline") : t("generic");
    },
    [t, th, tc],
  );
}
