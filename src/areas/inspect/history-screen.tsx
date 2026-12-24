"use client";

/** Inspections, changes and treatments of one colony by date, with trends. */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { AppLink } from "@/components/app/navigation";
import { PhotoCount, Photos } from "@/components/hive/photos";
import { action, Card, CollapsedSection, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { isFlagged } from "@/lib/hive/answers";
import type { ColonyRow } from "@/lib/hive/types";
import type { HistoryCursor, HistoryEntry } from "@/lib/services/inspection-history";
import { useTRPC } from "@/trpc/client";
import { useEventText } from "./event-text";
import { localInspection, patched } from "./saved";
import { useAnswerText, useDates } from "./text";
import { TrendLine } from "./trend-line";
import { recentPoints, trendsOf, type Trend } from "./trends";

type Entry = HistoryEntry | { kind: "text"; id: string; at: string; text: string };

const timeOf = (e: Entry) => (e.kind === "inspection" ? e.inspectedAt : e.at);

/** An entry with the changes made at the same visit. */
interface Block {
  entry: Entry;
  changes: Entry[];
}

/** Put changes under their inspection, and what shares a day under one date. Entries come newest first. */
function byDay(entries: Entry[], dateOf: (e: Entry) => string): { date: string; blocks: Block[] }[] {
  const visits = entries.filter((e) => e.kind === "inspection");
  // A change still waiting on this phone does not name its inspection, but has its time.
  const visitOf = (e: Entry) => (e.kind === "event" ? visits.find((v) => v.id === e.inspectionId || Date.parse(v.inspectedAt) === Date.parse(e.at)) : undefined);
  const days: { date: string; blocks: Block[] }[] = [];
  for (const entry of entries.filter((e) => !visitOf(e))) {
    const block = { entry, changes: entries.filter((e) => visitOf(e)?.id === entry.id) };
    const day = days.at(-1);
    if (day?.date === dateOf(entry)) day.blocks.push(block);
    else days.push({ date: dateOf(entry), blocks: [block] });
  }
  return days;
}

export function HistoryScreen({ params }: { params: Record<string, string> }) {
  const { data } = useHive();
  const t = useTranslations("inspect");
  const colony = data.hive.colonies.find((c) => c.id === params.colonyId);
  return colony ? <ColonyHistory colony={colony} /> : <MessageScreen title={t("noColony")} />;
}

/** What this phone holds: the latest inspection, what waits to be sent, and treatments. */
function useLocalEntries(colony: ColonyRow): Entry[] {
  const hive = useHive();
  const { data, waiting } = hive;
  const ids = new Set([
    ...(data.inspections[colony.id] ? [data.inspections[colony.id].id] : []),
    ...waiting.flatMap(({ item }) => (item.kind === "inspection" && item.input.colonyId === colony.id ? [item.input.clientId] : [])),
  ]);
  return [
    ...[...ids].flatMap((id) => {
      const found = localInspection(hive, id);
      return found ? [{ kind: "inspection" as const, ...found }] : [];
    }),
    ...waiting.flatMap(({ item }) =>
      item.kind === "event" && item.input.colonyId === colony.id
        ? [{ kind: "event" as const, id: item.input.clientId, type: item.input.type, at: item.input.at, data: item.input.data, inspectionId: null, memberId: null }]
        : [],
    ),
    ...data.hive.treatments
      .filter((x) => x.colonyId === colony.id)
      .map((x) => ({ kind: "event" as const, id: x.eventId, type: "treated", at: x.startedAt, data: { product: x.product, amount: x.amount }, inspectionId: null, memberId: null })),
  ];
}

function ColonyHistory({ colony }: { colony: ColonyRow }) {
  const t = useTranslations("inspect.history");
  const hive = useHive();
  const { data } = hive;
  const trpc = useTRPC();
  const input = { groupId: data.group.id, colonyId: colony.id };
  const history = useInfiniteQuery(
    trpc.inspections.history.infiniteQueryOptions(input, { initialCursor: null as HistoryCursor | null, getNextPageParam: (page) => page.nextCursor, retry: false }),
  );
  const { refetch, hasNextPage } = history;
  // Something new reached the server.
  useEffect(() => void refetch(), [data.generatedAt, refetch]);
  const dates = useDates(data.sites.find((s) => s.id === colony.siteId)?.timezone ?? data.group.timezone);
  const base = `/groups/${data.group.id}`;

  const local = useLocalEntries(colony);
  const remote: Entry[] = (history.data?.pages ?? []).flatMap((p) => p.items).map((e) => (e.kind === "inspection" ? { ...patched(hive, { ...e, events: [] }), kind: e.kind } : e));
  const name = (id: string) => data.hive.colonies.find((c) => c.id === id)?.name;
  const family: Entry[] = [
    ...(colony.parentId && name(colony.parentId) ? [{ kind: "text" as const, id: "parent", at: colony.startedAt, text: t("cameFrom", { colony: name(colony.parentId)! }) }] : []),
    ...data.hive.colonies
      .filter((c) => c.combinedIntoId === colony.id && c.endedAt)
      .map((c) => ({ kind: "text" as const, id: c.id, at: c.endedAt!, text: t("joinedBy", { colony: c.name }) })),
  ];
  // Entries older than the last page loaded wait for their page.
  const oldest = hasNextPage && remote.length > 0 ? Date.parse(timeOf(remote[remote.length - 1])) : -Infinity;
  const remoteIds = new Set(remote.map((e) => e.id));
  const entries = [...remote, ...[...local, ...family].filter((e) => !remoteIds.has(e.id) && Date.parse(timeOf(e)) >= oldest)].sort(
    (a, b) => Date.parse(timeOf(b)) - Date.parse(timeOf(a)),
  );
  const days = byDay(entries, (e) => dates.date(timeOf(e)));

  return (
    <Screen title={t("title", { name: colony.name })} link={{ href: `${base}/colonies/${colony.id}`, label: colony.name }}>
      <Trends colony={colony} />
      <Card title={t("list")}>
        {entries.length === 0 && !history.isFetching && <p>{t("empty")}</p>}
        <ol className="flex flex-col gap-4">
          {days.map(({ date, blocks }) => (
            <li key={blocks[0].entry.id} className="border-t pt-3">
              <h3 className="text-sm font-bold text-muted-foreground">{date}</h3>
              <ul>
                {blocks.map(({ entry, changes }) => (
                  <li key={`${entry.kind}-${entry.id}`}>
                    <EntryRow entry={entry} base={base} />
                    {changes.length > 0 && (
                      <ul className="mb-1.5 ml-1 border-l-2 pl-3">
                        {changes.map((e) => (
                          <li key={e.id}>
                            <EntryRow entry={e} base={base} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        {hasNextPage && (
          <button type="button" className={action({ kind: "plain" })} disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
            {t("older")}
          </button>
        )}
        {!history.data && (
          <p role="status" className="text-sm text-muted-foreground">
            {history.isFetching ? t("loading") : t("offline")}
          </p>
        )}
      </Card>
    </Screen>
  );
}

function EntryRow({ entry, base }: { entry: Entry; base: string }) {
  const t = useTranslations("inspect.history");
  const form = useTranslations("inspect.form");
  const { data } = useHive();
  const text = useAnswerText();
  const eventText = useEventText();
  const [open, setOpen] = useState(false);
  if (entry.kind === "event" && data.photos) {
    return (
      <div className="flex flex-col gap-2.5">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 w-full cursor-pointer items-center gap-3 text-left">
          <span className="min-w-0 flex-1 break-words">
            {eventText(entry)}
            <PhotoCount id={entry.id} />
          </span>
          <span aria-hidden>{open ? "−" : "+"}</span>
        </button>
        {open && <Photos target={{ kind: "event", id: entry.id }} />}
      </div>
    );
  }
  if (entry.kind !== "inspection") {
    return (
      <div className="flex min-h-12 items-center gap-3">
        <span className="min-w-0 break-words">{entry.kind === "text" ? entry.text : eventText(entry)}</span>
      </div>
    );
  }
  const problems = entry.answers.flatMap((a) => {
    const question = data.questions.find((q) => q.id === a.questionId);
    const flagged = question && a.origin === "observed" && isFlagged(question, a.value);
    return flagged ? [form("summary", { label: a.label, answer: text.inline({ kind: question.kind, options: a.options }, a.value) })] : [];
  });
  return (
    <AppLink href={`${base}/inspections/${entry.id}`} className="flex min-h-12 items-center gap-3 py-1.5">
      <span className="min-w-0 flex-1 break-words">
        <span className="font-bold underline">{t("inspection")}</span>
        <span className={problems.length ? "block text-[15px] font-bold text-problem" : "block text-[15px]"}>{problems.join(" ") || t("noProblems")}</span>
        {entry.nextNote && <span className="block text-[15px]">{t("note", { note: entry.nextNote })}</span>}
        <PhotoCount id={entry.id} />
      </span>
      <span aria-hidden>›</span>
    </AppLink>
  );
}

/** One line for each numeric or graded question that was observed at least twice. */
function Trends({ colony }: { colony: ColonyRow }) {
  const t = useTranslations("inspect.trends");
  const { data } = useHive();
  const trpc = useTRPC();
  const [open, setOpen] = useState(false);
  const query = useQuery(trpc.inspections.trends.queryOptions({ groupId: data.group.id, colonyId: colony.id }, { retry: false }));
  const { refetch } = query;
  useEffect(() => void refetch(), [data.generatedAt, refetch]);
  const questions = data.questions.filter((q) => !q.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder);
  const trends = trendsOf(questions, query.data ?? recentPoints(data.answers[colony.id] ?? []));
  if (trends.length === 0) return null;
  return (
    <CollapsedSection title={t("title")} summary={t("count", { count: trends.length })} open={open} onToggle={() => setOpen(!open)}>
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{query.data ? t("observedOnly") : t("recentOnly")}</p>
        {trends.map((trend) => (
          <TrendRow key={trend.key} trend={trend} colony={colony} />
        ))}
      </div>
    </CollapsedSection>
  );
}

function TrendRow({ trend, colony }: { trend: Trend; colony: ColonyRow }) {
  const t = useTranslations("inspect.trends");
  const { data } = useHive();
  const dates = useDates(data.sites.find((s) => s.id === colony.siteId)?.timezone ?? data.group.timezone);
  const { question, points, test, max } = trend;
  const value = (y: number) => (test ? t(test === "drone" ? "perCells" : "perBees", { rate: y }) : (question.options?.[y]?.label ?? String(y)));
  const [first, last] = [points[0], points[points.length - 1]];
  const label = test ? t(test === "drone" ? "droneTest" : "beeTest", { label: question.label }) : question.label;
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span>{label}</span>
        <strong className="text-right">{value(last.y)}</strong>
      </figcaption>
      <TrendLine points={points} min={0} max={max} height={48} dots={points.length <= 12} />
      <div aria-hidden className="flex justify-between text-sm text-muted-foreground">
        <span>{t("point", { date: dates.date(first.at), value: value(first.y) })}</span>
        <span>{dates.date(last.at)}</span>
      </div>
      <ul className="sr-only">
        {points.map((p) => (
          <li key={p.at}>{t("point", { date: dates.date(p.at), value: value(p.y) })}</li>
        ))}
      </ul>
    </figure>
  );
}
