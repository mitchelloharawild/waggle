/** Build the snapshot a phone keeps for use without reception. */
import { prisma } from "@/lib/db";
import type { AnswerState } from "@/lib/hive/answers";
import { NOTICE_DAYS } from "@/lib/hive/notices";
import { foldInspection } from "@/lib/hive/pending";
import { SNAPSHOT_VERSION, type InspectionSummary, type OpenNote, type QuestionRow, type SiteRow, type Snapshot } from "@/lib/hive/types";
import { requireGroup } from "@/lib/services/groups";
import { snapshotPhotos } from "@/lib/services/photos";
import { loadHive, toWire } from "@/lib/services/hive";
import { weatherCell } from "@/lib/weather";

/** Readings sent for the small charts. */
const READING_DAYS = 30;
const MAX_POINTS = 40;

/** Keep at most `max` evenly spaced items, always including the last. */
function thin<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = (items.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => items[Math.round(i * step)]);
}

/** Everything a group's phones need offline. */
export async function buildSnapshot(groupId: string, now = new Date()): Promise<Snapshot> {
  // Taken first, so anything saved while this runs is fetched again rather than missed.
  const generatedAt = now.toISOString();
  const group = await requireGroup(groupId);
  const since = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const [members, sites, types, sections, questions, hive, inspections, sensors, notices] = await Promise.all([
    prisma.member.findMany({ where: { groupId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, colour: true, archivedAt: true } }),
    prisma.site.findMany({
      where: { groupId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { stages: { select: { stage: true, startMonth: true, everyDays: true } } },
      omit: { groupId: true, createdAt: true, updatedAt: true },
    }),
    prisma.hiveType.findMany({ where: { groupId }, orderBy: { sortOrder: "asc" }, omit: { groupId: true } }),
    prisma.section.findMany({ where: { groupId }, orderBy: { sortOrder: "asc" }, omit: { groupId: true } }),
    prisma.question.findMany({
      where: { groupId },
      orderBy: { sortOrder: "asc" },
      include: { hiveTypes: { select: { typeId: true } } },
      omit: { groupId: true, createdAt: true, updatedAt: true, everyDays: true },
    }),
    loadHive(prisma, groupId),
    prisma.inspection.findMany({
      where: { colony: { groupId }, deletedAt: null },
      orderBy: [{ inspectedAt: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        clientId: true,
        colonyId: true,
        memberId: true,
        inspectedAt: true,
        nextNote: true,
        noteDoneAt: true,
        answers: { where: { origin: "observed" }, select: { questionId: true, value: true, origin: true, label: true } },
      },
    }),
    prisma.sensor.findMany({
      where: { colony: { groupId, endedAt: null } },
      include: { readings: { where: { at: { gte: since(READING_DAYS) } }, orderBy: { at: "asc" }, select: { at: true, value: true } } },
    }),
    prisma.activity.findMany({
      where: { groupId, type: "placement.conflict", createdAt: { gte: since(NOTICE_DAYS) } },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  const cells = sites.flatMap((s) => (s.lat !== null && s.lon !== null ? [weatherCell(s.lat, s.lon)] : []));
  const forecasts = await prisma.weather.findMany({ where: { kind: "forecast", cell: { in: cells } } });

  const questionRows = questions.map(({ hiveTypes, ...q }) => ({ ...toWire(q), typeIds: hiveTypes.map((t) => t.typeId) })) as QuestionRow[];

  const answers: Record<string, AnswerState[]> = {};
  const latest: Record<string, string> = {};
  const notes: Record<string, OpenNote[]> = {};
  for (const i of inspections) {
    answers[i.colonyId] = foldInspection(questionRows, answers[i.colonyId] ?? [], {
      inspectedAt: i.inspectedAt.toISOString(),
      answers: i.answers as InspectionSummary["answers"],
    });
    latest[i.colonyId] = i.id;
    if (i.nextNote && !i.noteDoneAt) (notes[i.colonyId] ??= []).push({ inspectionId: i.id, at: i.inspectedAt.toISOString(), note: i.nextNote });
  }
  // The latest inspection of each colony is sent whole, with carried and default answers.
  const whole = await prisma.answer.findMany({
    where: { inspectionId: { in: Object.values(latest) } },
    select: { inspectionId: true, questionId: true, value: true, origin: true, label: true },
  });
  const summaries: Record<string, InspectionSummary> = {};
  for (const i of inspections) {
    if (latest[i.colonyId] !== i.id) continue;
    summaries[i.colonyId] = {
      id: i.id,
      clientId: i.clientId,
      inspectedAt: i.inspectedAt.toISOString(),
      memberId: i.memberId,
      nextNote: i.nextNote,
      answers: whole.filter((a) => a.inspectionId === i.id).map(({ questionId, value, origin, label }) => ({ questionId, value, origin, label })),
    };
  }

  return {
    version: SNAPSHOT_VERSION,
    generatedAt,
    group: {
      id: group.id,
      name: group.name,
      timezone: group.timezone,
      joinFromTag: group.joinFromTag,
      contactPhone: group.contactPhone,
      registration: group.registration,
      hasSettingsPin: Boolean(group.settingsPin),
    },
    members: toWire(members),
    sites: sites.map((s) => {
      const forecast = s.lat !== null && s.lon !== null ? forecasts.find((f) => f.cell === weatherCell(s.lat!, s.lon!)) : undefined;
      return { ...toWire(s), forecast: forecast ? { days: forecast.data, fetchedAt: forecast.fetchedAt.toISOString() } : null };
    }) as unknown as SiteRow[],
    types: toWire(types) as Snapshot["types"],
    sections,
    questions: questionRows,
    hive,
    answers,
    inspections: summaries,
    notes,
    sensors: sensors.map((s) => ({
      id: s.id,
      colonyId: s.colonyId,
      metric: s.metric,
      unit: s.unit,
      label: s.label,
      lastValue: s.lastValue,
      lastAt: s.lastAt?.toISOString() ?? null,
      points: thin(s.readings, MAX_POINTS).map((r) => ({ at: r.at.toISOString(), value: r.value })),
    })),
    notices: notices.map((n) => ({ id: n.id, type: "placement.conflict", at: n.createdAt.toISOString(), data: n.data })) as Snapshot["notices"],
    photos: await snapshotPhotos(groupId, new Set(Object.values(latest))),
  };
}
