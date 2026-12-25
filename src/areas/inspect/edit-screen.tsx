"use client";

/** Correcting a saved inspection. Answers keep the wording they were asked with. */
import { useQueryClient } from "@tanstack/react-query";
import { nanoid } from "nanoid";
import { useNow, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { navigate } from "@/components/app/navigation";
import { useChanged, useUnsaved } from "@/components/app/unsaved";
import { LastTimeKey } from "@/components/hive/answer-row";
import { action, Card, LoadingScreen, MessageScreen, Screen } from "@/components/hive/screen";
import { Input } from "@/components/ui/input";
import { useHive } from "@/lib/client/hive-store";
import { getActor } from "@/lib/client/local-groups";
import { acceptableTime, type InspectionPatch } from "@/lib/hive/submission";
import { fromLocalInput, toLocalInput } from "@/lib/time";
import { useTRPC } from "@/trpc/client";
import { InspectionFields } from "./fields";
import { entered, toPatchAnswers, type Answers } from "./form-model";
import { NoteCard } from "./form-screen";
import { questionsAsAsked, withPatch, type InspectionView } from "./saved";
import { useInspection } from "./use-inspection";

export function EditScreen({ params }: { params: Record<string, string> }) {
  const t = useTranslations("inspect.saved");
  const { inspection, status, settled } = useInspection(params.inspectionId);
  // Wait for the server's wording, so the questions do not change while they are answered.
  const [shown, setShown] = useState<InspectionView | null>(null);
  if (!shown && inspection && settled) setShown(inspection);
  if (shown) return <EditForm inspection={shown} />;
  if (status === "loading" || inspection) return <LoadingScreen />;
  return <MessageScreen title={t(status === "missing" ? "missing" : "offline")} body={status === "missing" ? undefined : t("offlineHint")} />;
}

function EditForm({ inspection }: { inspection: InspectionView }) {
  const t = useTranslations("inspect.edit");
  const form = useTranslations("inspect.form");
  const { data, store: hive } = useHive();
  const trpc = useTRPC();
  const client = useQueryClient();
  const now = useNow();
  const groupId = data.group.id;
  const colony = data.hive.colonies.find((c) => c.id === inspection.colonyId);
  const timezone = data.sites.find((s) => s.id === colony?.siteId)?.timezone ?? data.group.timezone;
  const [answers, setAnswers] = useState<Answers>({ touched: {}, marked: [] });
  const [note, setNote] = useState(inspection.nextNote ?? "");
  const before = toLocalInput(inspection.inspectedAt, timezone);
  const [time, setTime] = useState(before);
  const [saving, setSaving] = useState(false);
  const saved = useRef(false);
  const back = `/groups/${groupId}/inspections/${inspection.id}`;

  const byId = new Map(inspection.answers.map((a) => [a.questionId, a]));
  const questions = questionsAsAsked(data.questions, inspection)
    .filter((q) => byId.has(q.id) || (!q.archivedAt && (q.typeIds.length === 0 || q.typeIds.includes(colony?.typeId ?? ""))))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const at = time === before ? new Date(inspection.inspectedAt) : fromLocalInput(time, timezone);
  const timeOk = at !== null && (time === before || acceptableTime(at, now));

  async function store(): Promise<boolean> {
    if (!at || !timeOk || saved.current) return false;
    saved.current = true;
    setSaving(true);
    const patch: InspectionPatch = {
      clientId: nanoid(),
      inspectionId: inspection.id,
      answers: toPatchAnswers(questions, answers.touched),
      ...(time === before ? {} : { inspectedAt: at.toISOString() }),
      ...(note.trim() === (inspection.nextNote ?? "") ? {} : { nextNote: note.trim() || null }),
    };
    try {
      await hive.submit([{ groupId, actor: getActor(groupId), kind: "inspection.update", input: patch }]);
    } catch {
      saved.current = false;
      setSaving(false);
      toast.error(form("notStored"));
      return false;
    }
    client.setQueryData(trpc.inspections.get.queryKey({ groupId, inspectionId: inspection.id }), (old) => old && withPatch(old, patch, data.questions));
    toast.success(t("done"));
    return true;
  }
  async function save() {
    if (await store()) navigate(back, { replace: true });
  }
  useUnsaved(useChanged([answers.touched, note, time]) && !saving, timeOk ? store : null);

  return (
    <Screen title={t("title", { name: colony?.name ?? "" })} link={{ href: back, label: form("close") }}>
      <Card title={t("time")}>
        <Input
          type="datetime-local"
          aria-label={t("time")}
          aria-invalid={!timeOk}
          aria-describedby="edit-time-problem"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          className="min-h-12 rounded-[10px] text-base"
        />
        <p id="edit-time-problem" role="status" className="font-bold text-problem empty:hidden">
          {timeOk ? null : t("badTime")}
        </p>
      </Card>
      <LastTimeKey />
      <InspectionFields
        sections={data.sections}
        questions={questions}
        states={[]}
        shown={(q) => {
          const touched = answers.touched[q.id];
          if (touched !== undefined) return { value: touched, checked: entered(q, touched) !== null };
          const answer = byId.get(q.id);
          return { value: answer?.value ?? null, checked: answer?.origin === "observed" && answer.value !== null };
        }}
        answers={answers}
        onChange={setAnswers}
        onClear={(id) => setAnswers({ ...answers, touched: { ...answers.touched, [id]: null } })}
        varroa={null}
        inspectionId={inspection.id}
      />
      <NoteCard value={note} onChange={setNote} />
      <button type="button" className={action()} disabled={saving || !timeOk} onClick={() => void save()}>
        {t("save")}
      </button>
    </Screen>
  );
}
