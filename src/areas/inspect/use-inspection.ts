"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useHive } from "@/lib/client/hive-store";
import { useTRPC } from "@/trpc/client";
import { errorReason } from "@/components/group/group-context";
import { localInspection, mergeInspection, patched, type InspectionView } from "./saved";

/** With a copy on this phone, wait no longer than this for the server's. */
const PATIENCE_MS = 4000;

/** An inspection from this phone and, with reception, the server. */
export function useInspection(id: string): { inspection: InspectionView | null; status: "loading" | "ready" | "offline" | "missing"; settled: boolean } {
  const hive = useHive();
  const trpc = useTRPC();
  const query = useQuery(trpc.inspections.get.queryOptions({ groupId: hive.data.group.id, inspectionId: id }, { retry: false }));
  const { refetch } = query;
  // A correction sent since then is on the server now.
  useEffect(() => void refetch(), [hive.data.generatedAt, refetch]);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);
  const inspection = mergeInspection(localInspection(hive, id), query.data ? patched(hive, query.data) : null);
  const waitingForServer = query.isFetching && !query.data;
  if (inspection) return { inspection, status: "ready", settled: !waitingForServer || waited };
  if (waitingForServer) return { inspection, status: "loading", settled: false };
  return { inspection, status: errorReason(query.error) === "INSPECTION_NOT_FOUND" ? "missing" : "offline", settled: true };
}
