"use client";

/** One inspection: just saved, or opened from the history. */
import { ScanLineIcon } from "lucide-react";
import { useNow, useTranslations } from "next-intl";
import { ColonyRow } from "@/areas/manage/colony-row";
import { AppLink, useLocation } from "@/components/app/navigation";
import { Photos } from "@/components/hive/photos";
import { action, BottomBar, Card, LoadingScreen, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import type { QueueItem } from "@/lib/client/offline-db";
import { isFlagged } from "@/lib/hive/answers";
import { colonyStatus, siteProgress } from "@/lib/hive/status";
import type { ColonyRow as Colony, QuestionRow } from "@/lib/hive/types";
import { colonyVisit } from "@/lib/hive/visits";
import { localHour } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useEventText } from "./event-text";
import { changesIn, questionsAsAsked, type InspectionView } from "./saved";
import { useAnswerText, useAssetName, useDates } from "./text";
import { useInspection } from "./use-inspection";

export function InspectionScreen({ params }: { params: Record<string, string> }) {
  const t = useTranslations("inspect.saved");
  const { data, refused } = useHive();
  const { inspection, status } = useInspection(params.inspectionId);
  const justSaved = useLocation()?.searchParams.has("saved");
  if (!inspection) {
    if (status === "loading") return <LoadingScreen />;
    return <MessageScreen title={t(status === "missing" ? "missing" : "offline")} body={status === "missing" ? undefined : t("offlineHint")} />;
  }
  const colony = data.hive.colonies.find((c) => c.id === inspection.colonyId);
  if (!colony) return <MessageScreen title={t("missing")} />;
  const problems = refused.filter(
    ({ item }) =>
      (item.kind === "inspection.update" && item.input.inspectionId === inspection.id) || (item.kind !== "inspection.update" && item.input.clientId === inspection.id),
  );
  if (justSaved && problems.length === 0) return <SavedScreen inspection={inspection} colony={colony} />;
  return <SavedInspectionScreen inspection={inspection} colony={colony} problems={problems} />;
}

/** One line of a list: what on the left, the answer on the right. */
export function Line({ label, children, problem }: { label: string; children: React.ReactNode; problem?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt>{label}</dt>
      <dd className={cn("text-right font-bold", problem && "text-problem")}>{children}</dd>
    </div>
  );
}

function SavedScreen({ inspection, colony }: { inspection: InspectionView; colony: Colony }) {
  const t = useTranslations("inspect.saved");
  const reasons = useTranslations("inspect.colony");
  const { data, waiting } = useHive();
  const now = useNow();
  const status = colonyStatus(data, colony, now);
  const dates = useDates(status.timezone);
  const text = useAnswerText();
  const base = `/groups/${data.group.id}`;
  const onPhone = waiting.some(({ item }) => (item.kind === "event" ? item.input.inspectionId : item.input.clientId) === inspection.id);
  const { since, answers } = changesIn(data, inspection);
  const changed = answers.flatMap(({ questionId, from, to }) => {
    const question = data.questions.find((q) => q.id === questionId);
    const [a, b] = question ? [text.text(question, from), text.inline(question, to)] : ["", ""];
    return question && a !== text.text(question, to) ? [{ question, line: question.kind === "varroa" ? text.text(question, to) : t("fromTo", { from: a, to: b }) }] : [];
  });
  const gear = useGearChanges(inspection);
  const progress = !colony.endedAt && status.site && siteProgress(data, status.site, now);
  const open = new Set(data.sections.filter((x) => x.alwaysOpen).map((x) => x.id));
  const checklist = data.questions.filter((q) => open.has(q.sectionId) && inspection.answers.some((a) => a.questionId === q.id));
  const checked = checklist.filter((q) => inspection.answers.some((a) => a.questionId === q.id && a.origin === "observed")).length;
  return (
    <>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3.5 px-4 pt-[max(20px,env(safe-area-inset-top))] pb-24">
        <div className="flex items-center gap-3.5" role="status">
          <svg aria-hidden viewBox="0 0 92 92" width={48} height={48} className="flex-none">
            <circle cx={46} cy={46} r={46} fill="var(--ok)" />
            <path d="M26 48l13 13 28-30" fill="none" stroke="var(--background)" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <h1 className="text-[26px] leading-tight font-bold">{t("title", { name: colony.name })}</h1>
            <p>
              {onPhone ? t("onPhone") : t("sent")} {checklist.length > 0 && t("checked", { checked, total: checklist.length })}
            </p>
          </div>
        </div>
        <Card title={since ? t("changedSince", { date: dates.date(since) }) : t("next")}>
          <dl className="flex flex-col gap-3">
            {changed.map(({ question, line }) => (
              <Line key={question.id} label={question.label}>
                {line}
              </Line>
            ))}
            {gear.map((g, i) => (
              <Line key={i} label={g.label}>
                {g.what}
              </Line>
            ))}
            {since && changed.length === 0 && gear.length === 0 && <div>{t("noChanges")}</div>}
            {colony.endedAt && (
              <Line label={t("ended")}>
                {reasons("endReason", { reason: colony.endReason ?? "other" })}
                {colony.newKeeperRegistration && <span className="block text-sm font-normal">{reasons("newKeeper", { number: colony.newKeeperRegistration })}</span>}
              </Line>
            )}
            {!colony.endedAt && status.due.date && <Line label={t("nextInspection")}>{status.due.overdueDays > 0 ? t("overdueNow", { reason: status.due.reason }) : t("about", { date: dates.plainDay(status.due.date) })}</Line>}
          </dl>
        </Card>
        {status.site && progress && progress.left.length > 0 && (
          <section aria-labelledby="still-to-inspect" className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-3 pt-1.5">
              <h2 id="still-to-inspect" className="text-lg leading-snug font-bold">
                {t("stillToInspect")}
              </h2>
              <span className="text-right text-sm text-muted-foreground">{t("progress", { done: progress.done, total: progress.total, site: status.site.name })}</span>
            </div>
            <ul className="flex flex-col gap-2.5">
              {progress.left.map((c) => (
                <li key={c.id}>
                  <ColonyRow visit={colonyVisit(data, c, status.today, localHour(now, status.timezone))} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {status.site && progress && progress.left.length === 0 && (
          <p className="py-1.5 text-center font-bold">{t("allDone", { total: progress.total, site: status.site.name })}</p>
        )}
        <div className="flex gap-2.5">
          <AppLink href={`${base}/inspections/${inspection.id}/edit`} className={cn(action({ kind: "plain" }), "flex-1")}>
            {t("edit")}
          </AppLink>
          <AppLink href={base} className={cn(action({ kind: "plain" }), "flex-1")}>
            {t("allColonies")}
          </AppLink>
        </div>
      </div>
      <BottomBar>
        <AppLink href={`${base}/scan`} className={action()}>
          <ScanLineIcon aria-hidden className="size-6" />
          {t("scanNext")}
        </AppLink>
      </BottomBar>
    </>
  );
}

/** Parts, treatments and queens changed at the time of the visit. */
function useGearChanges(inspection: InspectionView): { label: string; what: string }[] {
  const t = useTranslations("inspect.saved");
  const name = useAssetName();
  const { hive } = useHive().data;
  const own = <T extends { colonyId: string }>(rows: T[]) => rows.filter((r) => r.colonyId === inspection.colonyId);
  const then = (at: string | null) => at !== null && Date.parse(at) === Date.parse(inspection.inspectedAt);
  const part = (assetId: string) => {
    const asset = hive.assets.find((a) => a.id === assetId);
    return asset ? name(asset) : "";
  };
  return [
    ...own(hive.placements).flatMap((p) => (then(p.fromAt) ? [{ label: t("added"), what: part(p.assetId) }] : [])),
    ...own(hive.placements).flatMap((p) => (then(p.toAt) ? [{ label: t("removed"), what: part(p.assetId) }] : [])),
    ...own(hive.excluders).flatMap((e) => (then(e.fromAt) && !e.toAt ? [{ label: t("added"), what: t("excluder") }] : [])),
    ...own(hive.treatments).flatMap((x) => (then(x.startedAt) ? [{ label: t("treated"), what: x.product }] : [])),
    ...own(hive.reigns).flatMap((r) =>
      then(r.fromAt) ? [{ label: t("newQueen"), what: hive.queens.find((q) => q.id === r.queenId)?.name ?? "" }] : [],
    ),
  ];
}

function SavedInspectionScreen({ inspection, colony, problems }: { inspection: InspectionView; colony: Colony; problems: QueueItem[] }) {
  const t = useTranslations("inspect.saved");
  const { data, photos } = useHive();
  const site = data.sites.find((s) => s.id === colony.siteId);
  const dates = useDates(site?.timezone ?? data.group.timezone);
  const eventText = useEventText();
  const base = `/groups/${data.group.id}`;
  const questions = questionsAsAsked(data.questions, inspection).sort((a, b) => a.sortOrder - b.sortOrder);
  const member = data.members.find((m) => m.id === inspection.memberId);
  const shown = data.sections
    .map((section) => ({
      section,
      rows: questions
        .filter((q) => q.sectionId === section.id)
        .flatMap((question) => {
          const answer = inspection.answers.find((a) => a.questionId === question.id);
          return answer ? [{ question, answer }] : [];
        }),
    }))
    .filter((s) => s.rows.length > 0);
  // Photos of an answer that was taken back, or that this phone does not hold.
  const listed = new Set(shown.flatMap((s) => s.rows.map((r) => r.question.id)));
  const targets = [...(data.photos?.rows ?? []), ...photos].map((p) => p.target);
  const others = [...new Set(targets.flatMap((x) => (x.kind === "answer" && x.id === inspection.id && !listed.has(x.questionId) ? [x.questionId] : [])))];
  return (
    <Screen
      title={t("inspectionOf", { name: colony.name })}
      eyebrow={dates.dateTime(inspection.inspectedAt)}
      link={{ href: `${base}/colonies/${colony.id}`, label: colony.name }}
      detail={member && t("by", { name: member.name })}
    >
      {problems.map((p) => (
        <RefusedCard key={p.seq} entry={p} />
      ))}
      {shown.map(({ section, rows }) => (
        <Card key={section.id} title={section.title}>
          <SectionAnswers rows={rows} timezone={site?.timezone ?? data.group.timezone} />
          {rows.map(({ question }) => (
            <Photos key={question.id} target={{ kind: "answer", id: inspection.id, questionId: question.id }} of={question.label} offer={false} />
          ))}
        </Card>
      ))}
      {inspection.events.length > 0 && (
        <Card title={t("changes")}>
          <ul className="flex flex-col gap-2">
            {inspection.events.map((e) => (
              <li key={e.id} className="flex flex-col gap-2">
                {eventText(e)}
                <Photos target={{ kind: "event", id: e.id }} of={eventText(e)} offer={false} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      {inspection.nextNote && (
        <Card title={t("note")}>
          <p className="break-words whitespace-pre-line">{inspection.nextNote}</p>
        </Card>
      )}
      {others.map((questionId) => (
        <Photos
          key={questionId}
          target={{ kind: "answer", id: inspection.id, questionId }}
          of={data.questions.find((q) => q.id === questionId)?.label}
          offer={false}
        />
      ))}
      <Photos target={{ kind: "inspection", id: inspection.id }} />
      <AppLink href={`${base}/inspections/${inspection.id}/edit`} className={action()}>
        {t("edit")}
      </AppLink>
      <AppLink href={`${base}/colonies/${colony.id}/history`} className={action({ kind: "plain" })}>
        {t("history")}
      </AppLink>
    </Screen>
  );
}

/** Answers of one section. Entries nobody touched are summed up in one line. */
function SectionAnswers({ rows, timezone }: { rows: { question: QuestionRow; answer: InspectionView["answers"][number] }[]; timezone: string }) {
  const t = useTranslations("inspect.saved");
  const dates = useDates(timezone);
  const text = useAnswerText();
  const untouched = rows.filter((r) => r.answer.origin === "default");
  const listed = rows.filter((r) => r.answer.origin !== "default");
  return (
    <>
      {listed.length > 0 && (
        <dl className="flex flex-col gap-3">
          {listed.map(({ question, answer }) => (
            <Line key={question.id} label={question.label} problem={answer.origin === "observed" && isFlagged(question, answer.value)}>
              {answer.value === null ? <span className="font-normal text-muted-foreground">{t("notChecked")}</span> : text.text(question, answer.value)}
              {answer.origin === "carried" && (
                <span className="block text-sm font-normal text-muted-foreground">
                  {answer.observedAt ? t("carriedFrom", { date: dates.date(answer.observedAt) }) : t("carried")}
                </span>
              )}
            </Line>
          ))}
        </dl>
      )}
      {untouched.length > 0 && (
        <p className="text-sm text-muted-foreground">{t("nothingReported", { names: untouched.map((r) => r.question.label).join(", ") })}</p>
      )}
    </>
  );
}

/** A change the server refused, with its reason. */
function RefusedCard({ entry }: { entry: QueueItem }) {
  const t = useTranslations("inspect.saved");
  const errors = useTranslations("hive.errors");
  const { store } = useHive();
  const reason = entry.refused ?? "";
  return (
    <Card tone="problem" title={t("refused")}>
      <p>{errors.has(reason as never) ? errors(reason as never) : errors("generic")}</p>
      <button type="button" className={action({ kind: "plain" })} onClick={() => void store.retry(entry.seq)}>
        {t("retry")}
      </button>
    </Card>
  );
}
