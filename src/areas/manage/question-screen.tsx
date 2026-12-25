"use client";

/** Add a question, or change one. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { navigate } from "@/components/app/navigation";
import { leave, useChanged, useUnsaved } from "@/components/app/unsaved";
import { useActor, useGroup } from "@/components/group/group-context";
import { action, Card, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { PESTS_SECTION_KEY } from "@/lib/hive/answers";
import type { Prefill, QuestionRow } from "@/lib/hive/types";
import { useTRPC } from "@/trpc/client";
import { inputClass, NeedsReception, Toggles } from "./parts";
import { useSave } from "./use-save";

/** What a new entry under Pests and diseases starts with. */
const LEVELS = ["None", "Low", "Medium", "High"];

export function NewQuestionScreen() {
  return <QuestionForm question={null} />;
}

export function QuestionScreen({ params }: { params: Record<string, string> }) {
  const t = useTranslations("manage.question");
  const { data } = useHive();
  const question = data.questions.find((q) => q.id === params.questionId);
  return question ? <QuestionForm key={question.id} question={question} /> : <MessageScreen title={t("notFound")} />;
}

function QuestionForm({ question }: { question: QuestionRow | null }) {
  const t = useTranslations("manage.question");
  const tm = useTranslations("manage");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const { data, online } = useHive();
  const { busy, save } = useSave();
  const id = useId();
  const create = useMutation(trpc.questions.create.mutationOptions());
  const update = useMutation(trpc.questions.update.mutationOptions());
  const setArchived = useMutation(trpc.questions.setArchived.mutationOptions());
  const list = `/groups/${group.id}/questions`;

  const [label, setLabel] = useState(question?.label ?? "");
  const [sectionId, setSectionId] = useState(question?.sectionId ?? data.sections[0]?.id ?? "");
  const pest = data.sections.find((s) => s.id === sectionId)?.key === PESTS_SECTION_KEY;
  const [chosenKind, setKind] = useState<"choice" | "number">("choice");
  const kind = question?.kind ?? (pest ? "choice" : chosenKind);
  const [options, setOptions] = useState<{ value?: string; label: string }[]>(question?.options ?? [{ label: "" }, { label: "" }]);
  const [prefill, setPrefill] = useState<Prefill>(question?.prefill ?? "ask");
  const [first, setFirst] = useState(Math.max(0, question?.options?.findIndex((o) => o.value === question.defaultValue) ?? 0));
  const flag = question?.flag ?? null;
  const [warned, setWarned] = useState<number[]>(flag && "in" in flag ? (question?.options ?? []).flatMap((o, i) => (flag.in.includes(o.value) ? [i] : [])) : []);
  const [low, setLow] = useState(flag && "max" in flag ? String(flag.max ?? "") : "");
  const [high, setHigh] = useState(flag && "min" in flag ? String(flag.min ?? "") : "");
  const [warnMites, setWarnMites] = useState(Boolean(flag));
  const [some, setSome] = useState((question?.typeIds.length ?? 0) > 0);
  const [typeIds, setTypeIds] = useState(question?.typeIds ?? []);
  const types = data.types.filter((x) => !x.archivedAt || typeIds.includes(x.id));

  const toggle = <T,>(items: T[], item: T) => (items.includes(item) ? items.filter((x) => x !== item) : [...items, item]);
  const valid = label.trim() && (kind !== "choice" || options.every((o) => o.label.trim())) && (!some || typeIds.length > 0);

  function pickSection(next: string) {
    setSectionId(next);
    const pests = data.sections.find((s) => s.id === next)?.key === PESTS_SECTION_KEY;
    if (pests && options.every((o) => !o.label)) {
      setOptions(LEVELS.map((label) => ({ label })));
      setWarned([2, 3]);
    }
  }

  function removeOption(index: number) {
    setOptions(options.filter((_, i) => i !== index));
    setWarned(warned.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)));
    setFirst(first === index ? 0 : first > index ? first - 1 : first);
  }

  function store() {
    const limits = { ...(high ? { min: Number(high) } : {}), ...(low ? { max: Number(low) } : {}) };
    const fields = {
      label: label.trim(),
      flag:
        kind === "varroa" ? (warnMites ? { options: [] } : null) : kind === "number" ? (high || low ? limits : null) : { options: warned },
      typeIds: some ? typeIds : [],
    };
    const starts = pest ? ("default" as const) : prefill;
    const choices = options.map(({ value, label }) => ({ value, label: label.trim() }));
    const base = { groupId: group.id, actor: actor() };
    return save(() => {
      if (!question) {
        return create.mutateAsync({
          ...base,
          question: { ...fields, sectionId, kind: kind === "number" ? "number" : "choice", options: kind === "choice" ? choices : null, prefill: starts, defaultOption: starts === "default" ? (pest ? 0 : first) : null },
        });
      }
      const patch = {
        ...fields,
        ...(kind === "choice" ? { options: choices } : {}),
        // How a pest or varroa starts is part of how the section works.
        ...(pest ? {} : { prefill, defaultOption: prefill === "default" ? first : null }),
      };
      return update.mutateAsync({ ...base, questionId: question.id, patch });
    });
  }
  useUnsaved(
    useChanged([label, sectionId, chosenKind, options, prefill, first, warned, low, high, warnMites, some, typeIds]) && !busy,
    valid && online ? store : null,
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await store()) navigate(list);
  }

  async function archive(archived: boolean) {
    if (await save(() => setArchived.mutateAsync({ groupId: group.id, questionId: question!.id, archived, actor: actor() }))) navigate(list);
  }

  const answers = options.map((o, i) => ({ value: String(i), label: o.label.trim() || t("answer", { number: i + 1 }) }));
  return (
    <Screen title={question?.label ?? t("new")} eyebrow={question && t("edit")} link={{ href: list, label: t("allQuestions") }}>
      <NeedsReception />
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <Card>
          <label htmlFor={`${id}-label`} className="font-bold">
            {t("label")}
          </label>
          <input id={`${id}-label`} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} required className={inputClass} />
          <p className="text-sm text-muted-foreground">{question ? tm("questions.wording") : t("labelHint")}</p>
          {!question && (
            <>
              <label htmlFor={`${id}-section`} className="font-bold">
                {t("section")}
              </label>
              <select id={`${id}-section`} value={sectionId} onChange={(e) => pickSection(e.target.value)} className={inputClass}>
                {data.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              {!pest && (
                <>
                  <span className="font-bold">{t("kind")}</span>
                  <Toggles
                    label={t("kind")}
                    options={[
                      { value: "choice", label: t("kindChoice") },
                      { value: "number", label: t("kindNumber") },
                    ]}
                    chosen={[chosenKind]}
                    onToggle={(next) => {
                      setKind(next);
                      if (next === "number" && prefill === "default") setPrefill("ask");
                    }}
                  />
                </>
              )}
            </>
          )}
        </Card>

        {kind === "choice" && (
          <Card title={t("answers")}>
            {options.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input
                  aria-label={t("answer", { number: i + 1 })} placeholder={t("answer", { number: i + 1 })}
                  value={o.label}
                  onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  maxLength={30}
                  required
                  className={inputClass}
                />
                {!o.value && options.length > 2 && (
                  <button type="button" aria-label={t("removeAnswer", { number: i + 1 })} onClick={() => removeOption(i)} className={action({ kind: "plain" })}>
                    ×
                  </button>
                )}
              </div>
            ))}
            {options.length < 6 && (
              <button type="button" onClick={() => setOptions([...options, { label: "" }])} className={action({ kind: "plain" })}>
                {t("addAnswer")}
              </button>
            )}
            {(question || pest) && <p className="text-sm text-muted-foreground">{t(pest ? "pestHint" : "answersHint")}</p>}
          </Card>
        )}

        {!pest && (
          <Card title={t("starts")}>
            <Toggles
              label={t("starts")}
              options={[
                { value: "ask" as Prefill, label: t("startsAsk") },
                { value: "carry" as Prefill, label: t("startsCarry") },
                ...(kind === "choice" ? [{ value: "default" as Prefill, label: t("startsDefault") }] : []),
              ]}
              chosen={[prefill]}
              onToggle={setPrefill}
            />
            {prefill === "default" && <Toggles label={t("startsDefault")} options={answers} chosen={[String(first)]} onToggle={(v) => setFirst(Number(v))} />}
          </Card>
        )}

        <Card title={kind === "varroa" ? t("warnMites") : t("warn")}>
          {kind === "choice" && <Toggles label={t("warn")} options={answers} chosen={warned.map(String)} onToggle={(v) => setWarned(toggle(warned, Number(v)))} />}
          {kind === "varroa" && (
            <button type="button" aria-pressed={warnMites} onClick={() => setWarnMites(!warnMites)} className={action({ kind: warnMites ? "chosen" : "plain" })}>
              {t("warnMites")}
            </button>
          )}
          {kind === "number" && (
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  ["warnLow", low, setLow],
                  ["warnHigh", high, setHigh],
                ] as const
              ).map(([key, value, set]) => (
                <div key={key} className="flex flex-col gap-1.5">
                  <label htmlFor={`${id}-${key}`} className="text-sm font-bold">
                    {t(key)}
                  </label>
                  <input id={`${id}-${key}`} type="number" min={0} step="any" value={value} onChange={(e) => set(e.target.value)} className={inputClass} />
                </div>
              ))}
            </div>
          )}
          <p className="text-sm text-muted-foreground">{t("warnHint")}</p>
        </Card>

        <Card title={t("types")}>
          <Toggles
            label={t("types")}
            options={[
              { value: "all", label: t("allTypes") },
              { value: "some", label: t("someTypes") },
            ]}
            chosen={[some ? "some" : "all"]}
            onToggle={(v) => setSome(v === "some")}
          />
          {some && <Toggles label={t("someTypes")} options={types.map((x) => ({ value: x.id, label: x.name }))} chosen={typeIds} onToggle={(v) => setTypeIds(toggle(typeIds, v))} />}
          {some && typeIds.length === 0 && <p className="text-sm font-bold text-problem">{t("chooseType")}</p>}
        </Card>

        <button type="submit" className={action()} disabled={busy || !online || !valid}>
          {question ? tm("save") : t("create")}
        </button>
      </form>
      {question && (
        <>
          <button type="button" className={action({ kind: "plain" })} disabled={busy || !online} onClick={() => leave(() => void archive(!question.archivedAt))}>
            {t(question.archivedAt ? "restore" : "archive")}
          </button>
          {!question.archivedAt && <p className="text-sm text-muted-foreground">{t("archiveHint")}</p>}
        </>
      )}
    </Screen>
  );
}
