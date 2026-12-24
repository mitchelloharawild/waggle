"use client";

/** What to look for at this visit, on the colony screen and in the form. */
import { useTranslations } from "next-intl";
import { AppLink } from "@/components/app/navigation";
import { action, Card } from "@/components/hive/screen";
import type { Issue } from "@/lib/hive/answers";
import type { ColonyStatus } from "@/lib/hive/status";
import type { OpenNote } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { useAnswerText, useDates } from "./text";

/** Open issues, tests and treatments due. Nothing when there is none. */
export function CheckToday({
  status,
  treatment,
  form,
}: {
  status: ColonyStatus;
  /** Where a treatment is taken out: an address, or what a tap does. */
  treatment: string | (() => void);
  /** In the form each question can be answered from here. */
  form?: { answered: (questionId: string) => boolean; goTo: (questionId: string) => void };
}) {
  const t = useTranslations("inspect.check");
  const dates = useDates(status.timezone);
  const text = useAnswerText();
  const { varroa } = status.due;
  const varroaQuestion = status.questions.find((q) => q.kind === "varroa");
  const lastTest = status.states.find((s) => s.questionId === varroaQuestion?.id)?.lastTest;

  const issueDetail = ({ question, state }: Issue) => {
    const step = (value: unknown) => question.options?.findIndex((o) => o.value === value) ?? -1;
    const pest = question.kind === "varroa" || question.defaultValue !== null;
    const before = state.previous && question.kind === "choice" && state.previous.value !== state.value ? state.previous.value : null;
    const [now, then] = [step(state.value), step(before)];
    const direction = !pest || now < 0 || then < 0 ? "was" : now > then ? "up" : "down";
    const since = pest ? state.foundSince : state.flaggedSince;
    return [
      ...(before !== null ? [t("before", { direction, answer: text.inline(question, before) })] : []),
      t(pest ? "firstSeen" : "since", { date: dates.date(since ?? state.observedAt) }),
      ...(t.has(`tips.${question.key}` as never) ? [t(`tips.${question.key}` as never)] : []),
    ].join(" ");
  };

  const items: { key: string; title: string; detail?: string; questionId?: string }[] = [
    ...status.issues.map((issue) => ({
      key: issue.question.id,
      title: t("issue", { label: issue.question.label, answer: text.inline(issue.question, issue.state.value) }),
      detail: issueDetail(issue),
      questionId: issue.question.id,
    })),
    ...(varroa?.testNow && varroaQuestion
      ? [
          {
            key: "test",
            title: varroa.overdueDays > 0 ? t("testOverdue", { days: varroa.overdueDays }) : t("testDue"),
            detail: lastTest
              ? t("lastTest", { method: lastTest.method, date: dates.date(lastTest.at), count: lastTest.count })
              : t("neverTested"),
            questionId: varroaQuestion.id,
          },
        ]
      : []),
    ...status.treatments.map(({ row, date, overdueDays }) => ({
      key: row.id,
      title: overdueDays > 0 ? t("treatmentOverdue", { product: row.product, days: overdueDays }) : t("treatment", { product: row.product, date: dates.plainDay(date) }),
    })),
  ];
  if (items.length === 0) return null;
  return (
    <Card title={t("title")} tone="problem">
      <ul className="flex flex-col gap-2.5">
        {items.map(({ key, title, detail, questionId }) => (
          <li key={key} className="flex items-center gap-3">
            <span className="flex-1">
              <strong className="block">{title}</strong>
              {detail}
            </span>
            {!questionId &&
              (typeof treatment === "string" ? (
                <AppLink href={treatment} className={action({ kind: "plain", className: "min-h-11 flex-none" })}>
                  {t("takeOut")}
                </AppLink>
              ) : (
                <button type="button" onClick={treatment} className={action({ kind: "plain", className: "min-h-11 flex-none" })}>
                  {t("takeOut")}
                </button>
              ))}
            {form &&
              questionId &&
              (form.answered(questionId) ? (
                <span className="flex-none font-bold text-ok">✓ {t("answered")}</span>
              ) : (
                <button type="button" aria-label={t("answerNamed", { what: title })} onClick={() => form.goTo(questionId)} className={action({ kind: "plain", className: "min-h-11 flex-none" })}>
                  {t("answer")}
                </button>
              ))}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Notes left at earlier visits. In the form each can be ticked off. */
export function NotesCard({ notes, timezone, done, onDone }: { notes: OpenNote[]; timezone: string; done?: string[]; onDone?: (inspectionId: string) => void }) {
  const t = useTranslations("inspect.check");
  const dates = useDates(timezone);
  if (notes.length === 0) return null;
  return (
    <Card title={t("notes", { count: notes.length })}>
      <ul className="flex flex-col gap-3">
        {notes.map(({ inspectionId, at, note }) => {
          const ticked = done?.includes(inspectionId) ?? false;
          return (
            <li key={inspectionId} className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className={cn("block break-words whitespace-pre-line", ticked && "text-muted-foreground line-through")}>{note}</span>
                <span className="text-sm text-muted-foreground">{dates.date(at)}</span>
              </span>
              {onDone && (
                <button
                  type="button"
                  aria-pressed={ticked}
                  aria-label={t("doneNamed", { note })}
                  onClick={() => onDone(inspectionId)}
                  className={action({ kind: ticked ? "chosen" : "plain", className: "min-h-11 flex-none" })}
                >
                  {ticked && <span aria-hidden>✓</span>}
                  {t("done")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
