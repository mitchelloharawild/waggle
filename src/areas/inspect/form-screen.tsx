"use client";

/** The inspection form. */
import { useNow, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FormChanges } from "@/areas/gear/form-changes";
import { navigate, useLocation } from "@/components/app/navigation";
import { LastTimeKey } from "@/components/hive/answer-row";
import { Photos } from "@/components/hive/photos";
import { action, Card, LoadingScreen, MessageScreen, Screen } from "@/components/hive/screen";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { useHive } from "@/lib/client/hive-store";
import { getActor } from "@/lib/client/local-groups";
import { dropPhotosOf } from "@/lib/client/photos";
import { colonyStatus } from "@/lib/hive/status";
import type { ColonyRow, QuestionRow } from "@/lib/hive/types";
import { localDay } from "@/lib/time";
import { CheckToday, NotesCard } from "./check-today";
import { useDraft } from "./draft";
import { InspectionFields } from "./fields";
import { shownInNew, toInspection, type VarroaEntry } from "./form-model";
import { useDates } from "./text";

/** Longest note the server accepts. */
export const MAX_NOTE = 1000;

export function FormScreen({ params }: { params: Record<string, string> }) {
  const { data } = useHive();
  const t = useTranslations("inspect");
  const colony = data.hive.colonies.find((c) => c.id === params.colonyId);
  if (!colony) return <MessageScreen title={t("noColony")} />;
  if (colony.endedAt) return <MessageScreen title={t("ended.title", { name: colony.name })} body={t("ended.body")} />;
  return <ColonyForm colony={colony} />;
}

function ColonyForm({ colony }: { colony: ColonyRow }) {
  const t = useTranslations("inspect.form");
  const { data, store, photos } = useHive();
  const groupId = data.group.id;
  const status = colonyStatus(data, colony, useNow({ updateInterval: 60_000 }));
  const scanned = useLocation()?.searchParams.get("scanned");
  const tagId = data.hive.tags.find((tag) => scanned && tag.assetId === scanned && !tag.revokedAt)?.id ?? null;
  const { draft, stored, change, clear, start } = useDraft(groupId, colony.id, tagId);
  const dates = useDates(status.timezone);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [treating, setTreating] = useState(0);
  const saved = useRef(false);
  const back = `/groups/${groupId}/colonies/${colony.id}`;
  if (!draft) return <LoadingScreen />;

  const update = (patch: Parameters<typeof change>[0]) => void change(patch).catch(() => toast.error(t("notStored")));

  async function save() {
    if (!draft || saved.current) return;
    saved.current = true;
    setSaving(true);
    const base = { groupId, actor: getActor(groupId) };
    try {
      await store.submit([
        { ...base, kind: "inspection", input: toInspection(draft, status.questions, status.states, data.questions) },
        ...draft.events.map((input) => ({ ...base, kind: "event" as const, input })),
      ]);
    } catch {
      saved.current = false;
      setSaving(false);
      toast.error(t("notStored"));
      return;
    }
    await clear().catch(() => {});
    navigate(`/groups/${groupId}/inspections/${draft.inspectionId}?saved=1`, { replace: true });
  }

  const shown = (q: QuestionRow) => shownInNew(q, status.states, draft.touched);
  /** A varroa test is only answered by its count, or by mites seen when none is due. */
  const tested = (q: QuestionRow) => shown(q).checked && (!status.due.varroa?.testNow || Boolean((shown(q).value as VarroaEntry | null)?.test));
  const open = new Set(data.sections.filter((s) => s.alwaysOpen).map((s) => s.id));
  const checklist = status.questions.filter((q) => open.has(q.sectionId));
  const checked = checklist.filter((q) => shown(q).checked).length;
  const pictures = [...(data.photos?.rows ?? []), ...photos].some(({ target }) => (target.kind === "inspection" || target.kind === "answer") && target.id === draft.inspectionId);
  const doneNotes = draft.doneNotes ?? [];
  const nothing = !status.questions.some((q) => shown(q).checked) && draft.events.length === 0 && !draft.note.trim() && !doneNotes.length && !pictures;

  const earlier = stored && localDay(draft.startedAt, status.timezone) !== status.today;
  return (
    <Screen
      title={t("title", { name: colony.name })}
      eyebrow={dates.dateTime(draft.startedAt)}
      link={{ href: back, label: t("close") }}
      footer={
        <>
          <p className="flex min-h-6 justify-between gap-3 pb-1.5 text-[15px]" aria-live="polite">
            <strong>{checklist.length > 0 && t("checked", { checked, total: checklist.length })}</strong>
            <span className="text-muted-foreground">{stored && t("stored")}</span>
          </p>
          <button type="button" className={action()} disabled={saving} onClick={() => (nothing ? setAsking(true) : void save())}>
            {t("save")}
          </button>
        </>
      }
    >
      {earlier && (
        <Card tone="problem" title={t("earlier.title", { day: dates.date(draft.startedAt) })}>
          <p>{t("earlier.body")}</p>
        </Card>
      )}
      <InspectionFields
        before={(goTo) => (
          <>
            <CheckToday
              status={status}
              form={{ goTo, answered: (id) => status.questions.some((q) => q.id === id && (q.kind === "varroa" ? tested(q) : shown(q).checked)) }}
              treatment={() => setTreating(treating + 1)}
            />
            <NotesCard
              notes={status.notes}
              timezone={status.timezone}
              done={doneNotes}
              onDone={(id) => update({ doneNotes: doneNotes.includes(id) ? doneNotes.filter((n) => n !== id) : [...doneNotes, id] })}
            />
            <LastTimeKey />
          </>
        )}
        sections={data.sections}
        questions={status.questions}
        states={status.states}
        shown={shown}
        answers={draft}
        onChange={(answers) => update(answers)}
        varroa={status.due.varroa}
        inspectionId={draft.inspectionId}
        beforePhoto={() => change({})}
      >
        <Card title={t("changes")}>
          <FormChanges
            key={treating}
            first={treating > 0 ? "treat" : undefined}
            colonyId={colony.id}
            inspectionId={draft.inspectionId}
            at={draft.startedAt}
            value={draft.events}
            onChange={(events) => update({ events })}
          />
        </Card>
      </InspectionFields>
      <NoteCard value={draft.note} onChange={(note) => update({ note })} />
      <Photos target={{ kind: "inspection", id: draft.inspectionId }} before={() => change({})} />
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("empty.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("empty.body", { name: colony.name })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-12">{t("empty.back")}</AlertDialogCancel>
            <AlertDialogAction className="min-h-12" onClick={() => void save()}>
              {t("empty.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {stored && (
        <AlertDialog>
          <AlertDialogTrigger className={action({ kind: "quiet", className: "min-h-12" })}>{t("discard.button")}</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("discard.title")}</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="min-h-12">{t("discard.keep")}</AlertDialogCancel>
              <AlertDialogAction
                className="min-h-12"
                onClick={() =>
                  void clear()
                    .then(() => dropPhotosOf(groupId, [draft.inspectionId]))
                    .then(() => store.load())
                    .catch(() => {})
                    .then(start)
                }
              >
                {t("discard.confirm")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Screen>
  );
}

export function NoteCard({ value, onChange }: { value: string; onChange: (note: string) => void }) {
  const t = useTranslations("inspect.form");
  return (
    <Card title={t("note")}>
      <Textarea
        aria-label={t("note")}
        placeholder={t("noteHint")}
        maxLength={MAX_NOTE}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[70px] rounded-[10px] text-base"
      />
    </Card>
  );
}
