"use client";

/** Who is using this device, the "Who are you?" prompt and `?as=` links between devices. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { setIdentity, touchGroup, useHydrated, useIdentity } from "@/lib/client/local-groups";
import { useHive } from "@/lib/client/hive-store";
import { useTRPC } from "@/trpc/client";
import { useActor, useErrorMessage, useGroup, type GroupMember } from "./group-context";
import { IdentityDialog } from "@/components/identity-picker";
import { useLocation } from "@/components/app/navigation";
import { PushNudge } from "@/components/pwa/push-nudge";

interface IdentityApi {
  /** The current (active) member, or null. */
  me: GroupMember | null;
  /** Open the picker; resolves with the chosen member id, or null if dismissed. */
  requestIdentity: () => Promise<string | null>;
  /** Open the picker to switch identity. */
  openPicker: () => void;
}

const IdentityContext = createContext<IdentityApi | null>(null);

/** Current identity and the picker, inside the group shell. */
export function useGroupIdentity(): IdentityApi {
  const v = useContext(IdentityContext);
  if (!v) throw new Error("useGroupIdentity() must be used inside <GroupShell>");
  return v;
}

export function GroupShell({ children }: { children: React.ReactNode }) {
  const group = useGroup();
  const groupId = group.id;
  const t = useTranslations("group");
  const trpc = useTRPC();
  const { store } = useHive();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const hydrated = useHydrated();
  const { memberId, setMemberId } = useIdentity(groupId);
  const me = group.members.find((m) => m.id === memberId && !m.archivedAt) ?? null;

  const [explicitOpen, setExplicitOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const resolver = useRef<((id: string | null) => void) | null>(null);

  // Remember this group (and its current name) on this device.
  useEffect(() => {
    touchGroup({ id: groupId, name: group.name });
  }, [groupId, group.name]);

  // Device transfer: /groups/{id}?as={memberId} sets the identity, then the
  // parameter is stripped so the link isn't bookmarked or shared with it.
  const hasAsParam = hydrated && new URLSearchParams(window.location.search).has("as");
  useEffect(() => {
    const url = new URL(window.location.href);
    const as = url.searchParams.get("as");
    if (!as) return;
    url.searchParams.delete("as");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    const m = group.members.find((x) => x.id === as && !x.archivedAt);
    if (m) {
      setIdentity(groupId, m.id, group.name);
      toast.success(t("identity.nowActingAs", { name: m.name }));
    } else {
      toast.error(t("identity.transferUnknown"));
    }
    // Only on first mount of this group.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  const pathname = useLocation()?.pathname ?? "";
  const autoOpen = hydrated && !me && !dismissed && !hasAsParam;
  const open = explicitOpen || autoOpen;

  const close = useCallback((id: string | null) => {
    setExplicitOpen(false);
    setDismissed(true);
    resolver.current?.(id);
    resolver.current = null;
  }, []);

  const requestIdentity = useCallback(() => {
    resolver.current?.(null);
    setExplicitOpen(true);
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve;
    });
  }, []);
  const openPicker = useCallback(() => setExplicitOpen(true), []);

  const addMember = useMutation(
    trpc.groups.members.add.mutationOptions({
      onSuccess: () => store.refresh(),
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );

  function pick(id: string) {
    setMemberId(id, group.name);
    const m = group.members.find((x) => x.id === id);
    if (m && id !== memberId) toast.success(t("identity.youAre", { name: m.name }));
    close(id);
  }

  async function create(name: string) {
    const m = await addMember.mutateAsync({ groupId, name, actor: actor() });
    await store.refresh();
    setMemberId(m.id, group.name);
    toast.success(t("identity.youAre", { name: m.name }));
    close(m.id);
  }

  return (
    <IdentityContext.Provider value={{ me, requestIdentity, openPicker }}>
      {children}
      <PushNudge
        groupId={groupId}
        memberId={me?.id ?? null}
        suppressed={open || /\/(inspect|start)$/.test(pathname)}
      />
      <IdentityDialog
        open={open}
        onOpenChange={(o) => (o ? setExplicitOpen(true) : close(null))}
        members={group.members}
        currentMemberId={me?.id}
        onPick={pick}
        onCreate={create}
      />
    </IdentityContext.Provider>
  );
}
