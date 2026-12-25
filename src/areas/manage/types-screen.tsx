"use client";

/** The hive types a new hive can be. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { leave, useUnsaved } from "@/components/app/unsaved";
import { useActor, useGroup } from "@/components/group/group-context";
import { action, Card, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import type { HiveTypeRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { inputClass, NeedsReception } from "./parts";
import { useSave } from "./use-save";

export function HiveTypesScreen() {
  const t = useTranslations("manage.types");
  const ts = useTranslations("gear.assets");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const { data, online } = useHive();
  const { busy, save } = useSave();
  const id = useId();
  const create = useMutation(trpc.questions.createType.mutationOptions());
  const [name, setName] = useState("");
  const [like, setLike] = useState(data.types.find((x) => x.key === "langstroth")?.id ?? data.types[0]?.id ?? "");

  async function add() {
    const saved = await save(() => create.mutateAsync({ groupId: group.id, type: { name: name.trim(), likeTypeId: like }, actor: actor() }));
    if (saved) setName("");
    return saved;
  }
  useUnsaved(Boolean(name.trim()) && !busy, online ? add : null);

  return (
    <Screen title={t("title")} detail={t("hint")} link={{ href: `/groups/${group.id}/assets`, label: ts("title") }}>
      <NeedsReception />
      <Card>
        <ul className="flex flex-col divide-y">
          {data.types.map((type) => (
            <TypeRow key={type.id} type={type} />
          ))}
        </ul>
      </Card>
      <Card title={t("add")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
          className="flex flex-col gap-3">
          <label htmlFor={`${id}-name`} className="font-bold">
            {t("name")}
          </label>
          <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required className={inputClass} />
          <label htmlFor={`${id}-like`} className="font-bold">
            {t("like")}
          </label>
          <select id={`${id}-like`} value={like} onChange={(e) => setLike(e.target.value)} className={inputClass}>
            {data.types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
          <button type="submit" className={action({ kind: "plain" })} disabled={busy || !online || !name.trim()}>
            {t("add")}
          </button>
        </form>
      </Card>
    </Screen>
  );
}

function TypeRow({ type }: { type: HiveTypeRow }) {
  const t = useTranslations("manage.types");
  const tm = useTranslations("manage");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const { online } = useHive();
  const { busy, save } = useSave();
  const update = useMutation(trpc.questions.updateType.mutationOptions());
  const [name, setName] = useState<string | null>(null);
  const change = (patch: { name?: string; archived?: boolean }) => save(() => update.mutateAsync({ groupId: group.id, typeId: type.id, patch, actor: actor() }));
  async function rename() {
    const saved = await change({ name: name!.trim() });
    if (saved) setName(null);
    return saved;
  }
  useUnsaved(name !== null && name.trim() !== type.name && !busy, online && name?.trim() ? rename : null);

  if (name !== null) {
    return (
      <li className="py-2">
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <input aria-label={t("name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus className={inputClass} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={action({ kind: "plain" })} onClick={() => leave(() => setName(null))}>
              {t("cancel")}
            </button>
            <button type="submit" className={action({ kind: "chosen" })} disabled={busy || !online || !name.trim()}>
              {tm("save")}
            </button>
          </div>
        </form>
      </li>
    );
  }
  return (
    <li className="flex min-h-14 items-center gap-1">
      <span className="min-w-0 flex-1">
        <strong className="text-[15px]">{type.name}</strong>
        {type.archivedAt && <span className="block text-sm text-muted-foreground">{t("hidden")}</span>}
      </span>
      <button type="button" className={cn(action({ kind: "quiet" }), "min-h-12")} aria-label={t("renameLabel", { name: type.name })} onClick={() => setName(type.name)}>
        {t("rename")}
      </button>
      <button
        type="button"
        className={cn(action({ kind: "quiet" }), "min-h-12")}
        aria-label={t(type.archivedAt ? "showLabel" : "hideLabel", { name: type.name })}
        disabled={busy || !online}
        onClick={() => change({ archived: !type.archivedAt })}
      >
        {t(type.archivedAt ? "show" : "hide")}
      </button>
    </li>
  );
}
