"use client";

/** What each hive type is asked, and in which order. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AppLink } from "@/components/app/navigation";
import { useActor, useGroup } from "@/components/group/group-context";
import { action, Card, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { PESTS_SECTION_KEY, questionsFor } from "@/lib/hive/answers";
import type { QuestionRow, SectionRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { NeedsReception } from "./parts";
import { useSave } from "./use-save";

export function QuestionsScreen() {
  const t = useTranslations("manage.questions");
  const ts = useTranslations("group.settings");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const { data, online } = useHive();
  const { busy, save } = useSave();
  const reorder = useMutation(trpc.questions.reorder.mutationOptions());
  const root = `/groups/${group.id}/questions`;

  const offered = data.types.filter((x) => !x.archivedAt);
  const used = data.types.filter((x) => data.hive.colonies.some((c) => !c.endedAt && c.typeId === x.id));
  const [allTypes, setAllTypes] = useState(false);
  const types = allTypes || used.length === 0 ? offered : used;
  const [chosen, setChosen] = useState<string | null>(null);
  const typeId = chosen ?? types[0]?.id ?? "";

  // While reordering: every question of a section in its new order.
  const [order, setOrder] = useState<Record<string, string[]> | null>(null);
  const position = (sectionId: string) => {
    const ids = order?.[sectionId];
    return ids && new Map(ids.map((id, i) => [id, i]));
  };
  const asked = (section: SectionRow) => {
    const at = position(section.id);
    const list = questionsFor(data.questions, typeId).filter((q) => q.sectionId === section.id);
    return at ? list.sort((a, b) => at.get(a.id)! - at.get(b.id)!) : list;
  };
  /** Put a question on the other side of the one shown next to it. */
  const move = (section: SectionRow, question: QuestionRow, step: -1 | 1) => {
    const shown = asked(section);
    const neighbour = shown[shown.indexOf(question) + step];
    const all = order?.[section.id] ?? data.questions.filter((q) => q.sectionId === section.id).sort((a, b) => a.sortOrder - b.sortOrder).map((q) => q.id);
    const ids = all.filter((id) => id !== question.id);
    ids.splice(ids.indexOf(neighbour.id) + (step === 1 ? 1 : 0), 0, question.id);
    setOrder({ ...order, [section.id]: ids });
  };
  async function saveOrder() {
    const sections = Object.entries(order ?? {});
    const saved = await save(async () => {
      for (const [sectionId, questionIds] of sections) await reorder.mutateAsync({ groupId: group.id, sectionId, questionIds, actor: actor() });
    });
    if (saved) setOrder(null);
  }

  const archived = data.questions.filter((q) => q.archivedAt);
  return (
    <Screen title={t("title")} detail={t("hint")} link={{ href: `/groups/${group.id}/settings`, label: ts("title") }}>
      <NeedsReception />
      <div role="group" aria-label={t("types")} className="grid grid-cols-2 gap-1.5">
        {types.map((type) => (
          <button key={type.id} type="button" aria-pressed={type.id === typeId} onClick={() => setChosen(type.id)} className={action({ kind: type.id === typeId ? "chosen" : "plain" })}>
            {type.name}
          </button>
        ))}
      </div>
      {types.length < offered.length && (
        <button type="button" onClick={() => setAllTypes(true)} className={action({ kind: "quiet" })}>
          {t("moreTypes")}
        </button>
      )}

      {data.sections.map((section) => {
        const questions = asked(section);
        return (
          <Card key={section.id} title={section.title}>
            {questions.length === 0 && <p className="text-muted-foreground">{t("noneAsked")}</p>}
            <ul className="flex flex-col">
              {questions.map((q, i) => (
                <li key={q.id} className="flex min-h-14 items-center gap-2 border-t">
                  {order ? (
                    <>
                      <strong className="flex-1 text-[15px] leading-tight">{q.label}</strong>
                      {([-1, 1] as const).map((step) => (
                        <button
                          key={step}
                          type="button"
                          aria-label={t(step === -1 ? "up" : "down", { label: q.label })}
                          disabled={!questions[i + step]}
                          onClick={() => move(section, q, step)}
                          className="my-1 size-12 flex-none cursor-pointer rounded-[10px] border border-input bg-card text-xl disabled:opacity-30"
                        >
                          {step === -1 ? "↑" : "↓"}
                        </button>
                      ))}
                    </>
                  ) : (
                    <AppLink href={`${root}/${q.id}`} className="flex min-h-14 flex-1 items-center gap-3 py-1.5 no-underline">
                      <span className="min-w-0 flex-1">
                        <strong className="block text-[15px] leading-tight">{q.label}</strong>
                        <span className="text-sm text-muted-foreground">
                          <AnswersText question={q} />
                        </span>
                      </span>
                      <span className="flex-none text-sm">
                        <StartsText question={q} pest={section.key === PESTS_SECTION_KEY} />
                      </span>
                    </AppLink>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}

      {order ? (
        <button type="button" onClick={saveOrder} disabled={busy || !online} className={cn(action(), "sticky bottom-3")}>
          {t("saveOrder")}
        </button>
      ) : (
        <>
          <AppLink href={`${root}/new`} className={action({ kind: "plain" })}>
            {t("add")}
          </AppLink>
          <button type="button" onClick={() => setOrder({})} className={action({ kind: "plain" })}>
            {t("changeOrder")}
          </button>
        </>
      )}
      <p className="text-sm text-muted-foreground">{t("wording")}</p>

      {archived.length > 0 && !order && (
        <Card title={t("archived")}>
          <ul className="flex flex-col">
            {archived.map((q) => (
              <li key={q.id} className="border-t">
                <AppLink href={`${root}/${q.id}`} className="flex min-h-14 items-center text-[15px] font-bold no-underline">
                  {q.label}
                </AppLink>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Screen>
  );
}

function AnswersText({ question }: { question: QuestionRow }) {
  const t = useTranslations("manage.questions");
  if (question.kind === "varroa") return t("varroaAnswers");
  const labels = question.options?.map((o, i) => (i ? o.label.toLocaleLowerCase() : o.label)) ?? [];
  if (labels.length === 0) return t("number");
  return labels.length > 3 ? t("range", { first: labels[0], last: labels[labels.length - 1] }) : labels.join(", ");
}

function StartsText({ question, pest }: { question: QuestionRow; pest: boolean }) {
  const t = useTranslations("manage.questions.starts");
  if (question.kind === "varroa") return t("varroa");
  if (question.prefill !== "default") return t(question.prefill);
  return pest ? t("found") : t("default", { answer: question.options?.find((o) => o.value === question.defaultValue)?.label.toLocaleLowerCase() ?? "" });
}
