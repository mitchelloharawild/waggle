"use client";

/** Queens, one queen's record and her line. */
import { useQuery } from "@tanstack/react-query";
import { nanoid } from "nanoid";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AppLink, navigate } from "@/components/app/navigation";
import { leave, useChanged, useUnsaved } from "@/components/app/unsaved";
import { Photos } from "@/components/hive/photos";
import { action, Card, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { daughtersOf, mothersOf, SETTLING_DAYS } from "@/lib/hive/lineage";
import type { HiveState, QueenRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { previewEvents, toEvents, type Change } from "./changes";
import { SaveButton } from "./fields";
import { QueenFields, useMarkText, useQueenMissing } from "./queen-fields";
import { draftToQueen, emptyQueen, queenToDraft, type NewQueen } from "./queens";
import { useSaveChanges } from "./save";
import { useDates } from "./text";
import { useWhen, WhenField, wrongDay } from "./when-field";

/** The colony she leads, or the last one she led, or the one she was reared in. */
function queenColony(hive: HiveState, queen: QueenRow) {
  const reigns = hive.reigns.filter((r) => r.queenId === queen.id).sort((a, b) => Date.parse(b.fromAt) - Date.parse(a.fromAt));
  const reign = reigns.find((r) => !r.toAt) ?? reigns[0];
  return { colony: hive.colonies.find((c) => c.id === (reign?.colonyId ?? queen.rearedInColonyId)), leads: Boolean(reign && !reign.toAt) };
}

/** "Banksia. 2025. Still laying" */
function useQueenLine() {
  const t = useTranslations("gear.queens");
  const { data } = useHive();
  return (queen: QueenRow) => {
    const { colony, leads } = queenColony(data.hive, queen);
    const state = queen.endedAt ? t("ended") : leads ? t("laying") : t("noColony");
    return [colony?.name, queen.year, state].filter(Boolean).join(". ");
  };
}

export function QueensScreen() {
  const t = useTranslations("gear.queens");
  const line = useQueenLine();
  const { data } = useHive();
  const base = `/groups/${data.group.id}`;
  const newest = [...data.hive.queens].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const groups = [
    { key: "now", title: t("now"), queens: newest.filter((q) => !q.endedAt) },
    { key: "past", title: t("past"), queens: newest.filter((q) => q.endedAt) },
  ];
  return (
    <Screen title={t("title")} link={{ href: base, label: t("allColonies") }}>
      {newest.length === 0 && <p>{t("none")}</p>}
      {groups.map(
        (g) =>
          g.queens.length > 0 && (
            <Card key={g.key} title={g.title}>
              <ul className="flex flex-col divide-y">
                {g.queens.map((q) => (
                  <li key={q.id}>
                    <AppLink href={`${base}/queens/${q.id}`} className="flex min-h-14 flex-col justify-center py-1">
                      <strong>{q.name}</strong>
                      <span className="text-sm text-muted-foreground">{line(q)}</span>
                    </AppLink>
                  </li>
                ))}
              </ul>
            </Card>
          ),
      )}
      <p className="text-sm text-muted-foreground">{t("addHint")}</p>
      <AppLink href={`${base}/queens/new`} className={action({ kind: "plain" })}>
        {t("add")}
      </AppLink>
    </Screen>
  );
}

/** A queen without a colony, such as one reared and given away. */
export function NewQueenScreen() {
  const t = useTranslations("gear.queens");
  const requeen = useTranslations("gear.requeen");
  const { data, save, busy } = useSaveChanges();
  const base = `/groups/${data.group.id}`;
  const when = useWhen(data.group.timezone);
  const [draft, setDraft] = useState(() => ({ ...emptyQueen(nanoid(), "other"), sourceColonyId: data.hive.reigns.at(-1)?.colonyId ?? null }));
  const queenMissing = useQueenMissing();
  const arriving = { colony: null, at: when.at, timezone: data.group.timezone };
  const changes: Change[] = [{ type: "queen.recorded", data: { queen: draftToQueen(data.hive, draft, arriving) } }];
  const { problem } = previewEvents(data, toEvents(changes, when.at));
  const missing = queenMissing(draft) ?? (wrongDay(when) ? t("dayWrong") : null);
  const store = () => save(changes, when.atSave());
  useUnsaved(useChanged([draft, when.day]) && !busy, missing || problem ? null : store);
  return (
    <Screen title={t("newTitle")} link={{ href: `${base}/queens`, label: t("cancel") }} detail={t("newDetail")}>
      <Card>
        <WhenField when={when} />
        <QueenFields
          data={data}
          arriving={arriving}
          arrivals={[
            { value: "other", label: t("rearedHere") },
            { value: "bought", label: requeen("bought") },
            { value: "swarm", label: requeen("swarm") },
            { value: "unknown", label: requeen("unknown") },
          ]}
          value={draft}
          onChange={setDraft}
        />
      </Card>
      <SaveButton
        label={t("save")}
        missing={missing}
        problem={problem}
        busy={busy}
        onSave={async () => {
          if (await store()) navigate(`${base}/queens/${draft.id}`);
        }}
      />
    </Screen>
  );
}

export function QueenScreen({ params: { queenId } }: { params: Record<string, string> }) {
  const t = useTranslations("gear.queens");
  const q = useTranslations("gear.queen");
  const requeen = useTranslations("gear.requeen");
  const dates = useDates();
  const markText = useMarkText();
  const line = useQueenLine();
  const { data, save, busy, settle } = useSaveChanges();
  const [editing, setEditing] = useState(false);
  const [ending, setEnding] = useState(false);
  const { hive } = data;
  const queen = hive.queens.find((x) => x.id === queenId);
  if (!queen) return <MessageScreen title={t("missing")} />;
  const base = `/groups/${data.group.id}`;
  const { colony, leads } = queenColony(hive, queen);
  const reigns = hive.reigns.filter((r) => r.queenId === queen.id);
  const reared = hive.colonies.find((c) => c.id === queen.rearedInColonyId);
  const mothers = mothersOf(hive.queens, queen.id).reverse();
  const daughters = daughtersOf(hive.queens, queen.id);
  const facts: [string, string | null][] = [
    [q("year"), queen.year ? String(queen.year) : null],
    [q("mark"), queen.mark && markText(queen.mark)],
    [q("arrival"), queen.origin === "reared" ? t("reared") : requeen(queen.origin)],
    [q("rearedIn"), reared?.name ?? null],
    [q("breeder"), queen.breeder],
    [q("line"), queen.line],
    [q("mating"), queen.mating && q(`matings.${queen.mating}`)],
    [q("matingNote"), queen.matingNote],
  ];
  const record = async (change: Change) => {
    const saved = await save([change], new Date().toISOString());
    if (saved) {
      setEditing(false);
      setEnding(false);
    }
    settle();
    return saved;
  };
  const family = [
    ...mothers.map((m, i) => ({ queen: m, depth: i })),
    { queen, depth: mothers.length },
    ...daughters.map((d) => ({ queen: d.queen, depth: mothers.length + d.depth })),
  ];
  return (
    <Screen title={queen.name} eyebrow={queen.endedAt ? t("endedOn", { date: dates.fullDay(queen.endedAt) }) : leads ? t("laying") : t("noColony")} link={colony && !colony.endedAt ? { href: `${base}/colonies/${colony.id}`, label: colony.name } : { href: `${base}/queens`, label: t("all") }}>
      <Card title={t("line")}>
        <ol className="flex flex-col">
          {family.map(({ queen: relative, depth }) => (
            <li key={relative.id} aria-level={depth + 1} style={{ paddingLeft: Math.min(depth, 6) * 18 }}>
              <AppLink
                href={`${base}/queens/${relative.id}`}
                aria-current={relative.id === queen.id ? "page" : undefined}
                className={cn("flex min-h-14 flex-col justify-center border-l-2 py-1 pl-3", relative.id === queen.id && "rounded-r-[10px] border-foreground bg-last")}
              >
                <strong>{relative.name}</strong>
                <span className="text-sm text-muted-foreground">{line(relative)}</span>
              </AppLink>
            </li>
          ))}
        </ol>
        {mothers.length === 0 && <p className="text-sm text-muted-foreground">{t("motherUnknown")}</p>}
        {daughters.length === 0 && <p className="text-sm text-muted-foreground">{t("noDaughters")}</p>}
      </Card>
      {editing ? (
        <EditQueen queen={queen} busy={busy} onSave={record} onCancel={() => leave(() => setEditing(false))} />
      ) : (
        <Card title={t("record")}>
          <dl className="flex flex-col gap-2">
            {facts.map(
              ([label, value]) =>
                value && (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-right font-bold break-words">{value}</dd>
                  </div>
                ),
            )}
            {reigns.map((r) => (
              <div key={r.id} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{t("led", { name: hive.colonies.find((c) => c.id === r.colonyId)?.name ?? "" })}</dt>
                <dd className="text-right font-bold">{dates.months(r.fromAt, r.toAt)}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className={action({ kind: "plain" })} onClick={() => setEditing(true)}>
            {t("edit")}
          </button>
        </Card>
      )}
      <Photos target={{ kind: "queen", id: queen.id }} />
      {reigns.length > 0 && <Traits queenId={queen.id} />}
      {!queen.endedAt &&
        (ending ? (
          <Card title={t("endTitle", { name: queen.name })}>
            <p>{t("endHint")}</p>
            <button type="button" disabled={busy} className={action()} onClick={() => leave(() => void record({ type: "queen.ended", colonyId: leads ? colony!.id : null, data: { queenId: queen.id } }))}>
              {t("endConfirm")}
            </button>
            <button type="button" className={action({ kind: "quiet" })} onClick={() => setEnding(false)}>
              {t("cancel")}
            </button>
          </Card>
        ) : (
          <button type="button" className={action({ kind: "plain" })} onClick={() => setEnding(true)}>
            {t("end")}
          </button>
        ))}
    </Screen>
  );
}

function EditQueen({ queen, busy, onSave, onCancel }: { queen: QueenRow; busy: boolean; onSave: (change: Change) => Promise<boolean>; onCancel: () => void }) {
  const t = useTranslations("gear.queens");
  const requeen = useTranslations("gear.requeen");
  const { data } = useHive();
  const [draft, setDraft] = useState(() => queenToDraft(queen));
  const queenMissing = useQueenMissing();
  const arriving = { colony: null, at: queen.createdAt, timezone: data.group.timezone };
  const { id, ...edited }: NewQueen = draftToQueen(data.hive, { ...draft, motherId: draft.motherId ?? null }, arriving);
  const change: Change = { type: "queen.updated", data: { queenId: id, patch: edited } };
  const { problem } = previewEvents(data, toEvents([change], queen.createdAt));
  const missing = queenMissing(draft);
  const store = () => onSave(change);
  useUnsaved(useChanged(draft) && !busy, missing || problem ? null : store);
  return (
    <Card title={t("edit")}>
      <QueenFields
        data={data}
        arriving={arriving}
        arrivals={[
          { value: "here", label: t("reared") },
          { value: "bought", label: requeen("bought") },
          { value: "swarm", label: requeen("swarm") },
          { value: "unknown", label: requeen("unknown") },
        ]}
        value={draft}
        onChange={setDraft}
      />
      <SaveButton label={t("saveEdit")} missing={missing} problem={problem} busy={busy} onSave={() => void store()} />
      <button type="button" className={action({ kind: "quiet" })} onClick={onCancel}>
        {t("cancel")}
      </button>
    </Card>
  );
}

/** What inspections observed while she led a colony. Counted by the server, from all of them. */
function Traits({ queenId }: { queenId: string }) {
  const t = useTranslations("gear.traits");
  const { data } = useHive();
  const trpc = useTRPC();
  const traits = useQuery(trpc.gear.queenTraits.queryOptions({ groupId: data.group.id, queenId }, { refetchOnMount: "always" }));
  const label = (question: { options: { value: string; label: string }[] | null }, value: string) => question.options?.find((o) => o.value === value)?.label ?? value;
  return (
    <Card title={t("title")}>
      {traits.data ? (
        traits.data.length === 0 ? (
          <p>{t("none", { weeks: SETTLING_DAYS / 7 })}</p>
        ) : (
          <>
            <dl className="flex flex-col gap-2">
              {traits.data.map((s) => (
                <div key={s.question.id} className="flex justify-between gap-4">
                  <dt>
                    {s.question.label}
                    <span className="block text-sm text-muted-foreground">{t("inspections", { count: s.inspections })}</span>
                  </dt>
                  <dd className="text-right font-bold">{s.counts.map((c) => t("times", { answer: label(s.question, c.value), count: c.count })).join(", ")}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-muted-foreground">{t("hint", { weeks: SETTLING_DAYS / 7 })}</p>
          </>
        )
      ) : (
        <p>{t(traits.isError || traits.fetchStatus === "paused" ? "needsReception" : "loading")}</p>
      )}
    </Card>
  );
}
