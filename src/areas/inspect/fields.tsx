"use client";

/** The questions of an inspection by section, for a new one and for a correction. */
import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";
import { flushSync } from "react-dom";
import { ChoiceRow, NumberRow } from "@/components/hive/answer-row";
import { Photos } from "@/components/hive/photos";
import { action, Card, CollapsedSection } from "@/components/hive/screen";
import { isFlagged, isFound, markNothingElse, PESTS_SECTION_KEY, pestsList, TROPILAELAPS_KEY, type AnswerState } from "@/lib/hive/answers";
import type { VarroaDue } from "@/lib/hive/schedule";
import type { QuestionRow, SectionRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { entered, setAnswer, type Answers, type Shown, type VarroaEntry } from "./form-model";
import { useAnswerText } from "./text";
import { VarroaRow } from "./varroa-row";

/** Suspecting one of these shows a reminder to contact the authority. */
const REPORTABLE = new Set(["american_foulbrood", "european_foulbrood", TROPILAELAPS_KEY]);
/** Also found by a mite test. */
const SEEN_IN_TEST = new Set(["braula", TROPILAELAPS_KEY]);
/** Answers named in the heading of a closed section, besides flagged ones. */
const SUMMARY_ANSWERS = 2;

const placeOf = (questionId: string) => `question-${questionId}`;

/** Where a question is on the page, to go to it. */
function Place({ questionId, children }: { questionId: string; children: React.ReactNode }) {
  return (
    <div id={placeOf(questionId)} tabIndex={-1} className="outline-none">
      {children}
    </div>
  );
}

export interface FieldsProps {
  sections: SectionRow[];
  /** The questions to ask, in order. */
  questions: QuestionRow[];
  /** Latest observed answers, which arrange the pests. */
  states: AnswerState[];
  shown: (question: QuestionRow) => Shown;
  answers: Answers;
  onChange: (answers: Answers) => void;
  /** Set when a mite test may be due. */
  varroa: VarroaDue | null;
  /** Takes back an answer that was already saved. */
  onClear?: (questionId: string) => void;
  /** The inspection that photos of a pest are added to. */
  inspectionId: string;
  /** Runs before a photo is stored. */
  beforePhoto?: () => Promise<void>;
  /** Placed above the questions. `goTo` opens the section of a question and brings it into view. */
  before?: (goTo: (questionId: string) => void) => React.ReactNode;
  /** Placed after the sections that are always open and the pests. */
  children?: React.ReactNode;
}

export function InspectionFields(props: FieldsProps) {
  const { sections, questions, shown, before, children } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const text = useAnswerText();
  const t = useTranslations("inspect.form");
  const asked = sections
    .map((section) => ({ section, questions: questions.filter((q) => q.sectionId === section.id) }))
    .filter((s) => s.questions.length > 0);

  const summaryOf = (list: QuestionRow[]) => {
    const known = list.map((q) => ({ q, value: entered(q, shown(q).value) })).filter((a) => a.value !== null);
    const flagged = known.filter((a) => isFlagged(a.q, a.value));
    const others = known.filter((a) => !flagged.includes(a)).slice(0, Math.max(0, SUMMARY_ANSWERS - flagged.length));
    const said = (named: typeof known) => named.map(({ q, value }) => t("summary", { label: q.label, answer: text.inline(q, value) })).join(" ");
    return { summary: said(others) || (flagged.length > 0 ? "" : t("nothingChecked")), problem: said(flagged) };
  };

  const goTo = (questionId: string) => {
    const section = questions.find((q) => q.id === questionId)?.sectionId;
    if (section) flushSync(() => setOpen((now) => new Set([...now, section])));
    const place = document.getElementById(placeOf(questionId));
    place?.scrollIntoView({ block: "center" });
    place?.focus({ preventScroll: true });
  };

  const isPests = ({ section }: (typeof asked)[number]) => !section.alwaysOpen && section.key === PESTS_SECTION_KEY;
  const collapsed = ({ section, questions: list }: (typeof asked)[number]) => {
    const toggle = () => setOpen((now) => new Set(now.has(section.id) ? [...now].filter((id) => id !== section.id) : [...now, section.id]));
    const shared = { title: section.title, open: open.has(section.id), onToggle: toggle };
    if (section.key === PESTS_SECTION_KEY) return <PestsSection key={section.id} {...props} {...shared} questions={list} />;
    return (
      <CollapsedSection key={section.id} {...shared} {...summaryOf(list)}>
        <div>
          {list.map((q) => (
            <Place key={q.id} questionId={q.id}>
              <AnswerRow question={q} {...props} />
            </Place>
          ))}
        </div>
      </CollapsedSection>
    );
  };

  return (
    <>
      {before?.(goTo)}
      {asked
        .filter((s) => s.section.alwaysOpen)
        .map(({ section, questions: list }) => (
          <Card key={section.id} title={section.title}>
            <div>
              {list.map((q) => (
                <Place key={q.id} questionId={q.id}>
                  <AnswerRow question={q} {...props} />
                </Place>
              ))}
            </div>
          </Card>
        ))}
      {asked.filter(isPests).map(collapsed)}
      {children}
      {asked.filter((s) => !s.section.alwaysOpen && !isPests(s)).map(collapsed)}
    </>
  );
}

function AnswerRow({ question, states, shown, answers, onChange, onClear, compact }: FieldsProps & { question: QuestionRow; compact?: boolean }) {
  const t = useTranslations("inspect.form");
  const { value, checked } = shown(question);
  const set = (next: unknown) => onChange(setAnswer(answers, question.id, next));
  if (question.kind === "number") {
    return <NumberRow label={question.label} value={value as number | null} checked={checked} onChange={set} compact={compact} />;
  }
  /** Tapping a checked answer again takes it back. */
  const pick = (next: string) => {
    if (next !== value || !checked) set(next);
    else if (answers.touched[question.id] !== undefined) set(null);
    else onClear?.(question.id);
  };
  return (
    <>
      <ChoiceRow
        label={question.label}
        options={question.options ?? []}
        value={value as string | null}
        checked={checked}
        onPick={pick}
        usual={!states.some((s) => s.questionId === question.id)}
        compact={compact}
      />
      {REPORTABLE.has(question.key) && isFlagged(question, value) && (
        <p role="status" className="mb-2 rounded-[10px] bg-problem-soft p-3 text-[15px] text-problem">
          {t("authority")}
        </p>
      )}
    </>
  );
}

function PestsSection(props: FieldsProps & { title: string; open: boolean; onToggle: () => void }) {
  const { questions, states, shown, answers, onChange, onClear, varroa, title, open, onToggle } = props;
  const t = useTranslations("inspect.pests");
  const form = useTranslations("inspect.form");
  const text = useAnswerText();
  const [more, setMore] = useState(false);
  const list = pestsList(questions, states, varroa?.testNow ?? false);

  const entry = questions.find((q) => q.kind === "varroa");
  const varroaValue = entry ? (shown(entry).value as VarroaEntry | null) : null;
  const tested = Boolean(varroaValue?.test && varroaValue.test.count !== null);
  const due = !varroa?.testNow || tested ? null : varroa.overdueDays > 0 ? t("testOverdue", { days: varroa.overdueDays }) : t("testDue");

  const found = questions.filter((q) => isFound(q, entered(q, shown(q).value)));
  const looked = questions.some((q) => shown(q).checked);
  const flagged = found.filter((q) => isFlagged(q, entered(q, shown(q).value)));
  const said = (q: QuestionRow) => form("summary", { label: q.label, answer: text.inline(q, shown(q).value) });
  const problem = [
    ...flagged.map(said),
    ...(varroaValue?.test && !tested ? [t("noCount")] : []),
    ...(due ? [varroa!.overdueDays > 0 ? t("summaryOverdue") : t("summaryDue")] : []),
  ].join(" ");
  const minor = found.filter((q) => !flagged.includes(q)).map(said).join(" ");

  const inTest = questions.filter(
    (q) => SEEN_IN_TEST.has(q.key) && !list.foundLastTime.includes(q) && (tested || (q.key === TROPILAELAPS_KEY && isFound(q, shown(q).value))),
  );
  const others = list.others.filter((q) => !inTest.includes(q));
  const photosOf = (q: QuestionRow) => (
    <Photos
      target={{ kind: "answer", id: props.inspectionId, questionId: q.id }}
      of={q.label}
      offer={isFound(q, entered(q, shown(q).value)) && shown(q).checked}
      before={props.beforePhoto}
    />
  );
  const varroaRow = (q: QuestionRow) => (
    <VarroaRow
      key={q.id}
      question={q}
      value={varroaValue}
      due={due}
      onChange={(value) => onChange(setAnswer(answers, q.id, value ?? (onClear ? {} : null)))}
    >
      {inTest.length > 0 && (
        <div>
          <p className="pb-2 text-[15px] font-bold">{t("inTest")}</p>
          {inTest.map((x) => (
            <Fragment key={x.id}>
              <AnswerRow {...props} question={x} compact />
              {photosOf(x)}
            </Fragment>
          ))}
        </div>
      )}
    </VarroaRow>
  );
  const rows = (items: QuestionRow[]) =>
    items.map((q) => (
      <Place key={q.id} questionId={q.id}>
        {q.kind === "varroa" ? varroaRow(q) : <AnswerRow {...props} question={q} compact />}
        {photosOf(q)}
      </Place>
    ));

  const marked = answers.marked.length > 0;
  /** Mark every untouched entry as looked for, or take that back. */
  const nothingElse = () => {
    if (marked) {
      const touched = Object.fromEntries(Object.entries(answers.touched).filter(([id]) => !answers.marked.includes(id)));
      return onChange({ touched, marked: [] });
    }
    const observed = Object.fromEntries(questions.filter((q) => shown(q).checked).map((q) => [q.id, shown(q).value]));
    const added = Object.entries(markNothingElse(questions, { ...observed, ...answers.touched })).filter(
      ([id]) => answers.touched[id] === undefined && observed[id] === undefined,
    );
    onChange({ touched: { ...answers.touched, ...Object.fromEntries(added) }, marked: added.map(([id]) => id) });
  };

  return (
    <CollapsedSection
      title={title}
      summary={minor || (problem ? "" : looked ? t("nothingFound") : t("nothingReported"))}
      problem={problem}
      open={open}
      onToggle={onToggle}
    >
      <div className="flex flex-col gap-3">
        <button type="button" aria-pressed={marked} onClick={nothingElse} className={cn(action({ kind: marked ? "chosen" : "plain" }), "w-full")}>
          {t("nothingElse")}
          {marked && <span aria-hidden>✓</span>}
        </button>
        {list.foundLastTime.length > 0 && (
          <div>
            <h3 className="pb-2 font-bold">{t("foundLastTime")}</h3>
            {rows(list.foundLastTime)}
          </div>
        )}
        {list.varroa && rows([list.varroa])}
        {!list.showAll && (
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className={cn(action({ kind: "plain" }), "w-full justify-between")}
          >
            <span>{t("somethingElse")}</span>
            <span className="font-normal">
              {t("more", { count: others.length })} <span aria-hidden>{more ? "−" : "+"}</span>
            </span>
          </button>
        )}
        {(list.showAll || more) && <div>{rows(others)}</div>}
      </div>
    </CollapsedSection>
  );
}
