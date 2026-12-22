/** The demo group, for the seed and for tests. Dates count back from now. */
import { prisma } from "@/lib/db";
import type { EventData, HiveEventInput, HiveEventType } from "@/lib/hive/events";
import type { WeatherDay } from "@/lib/hive/schedule";
import { createGroup } from "@/lib/services/groups";
import { recordEvent } from "@/lib/services/hive";
import { saveInspection } from "@/lib/services/inspections";
import { createSite } from "@/lib/services/sites";
import { createTags } from "@/lib/services/tags";
import { addDays, localDay } from "@/lib/time";
import { weatherCell } from "@/lib/weather";
import { nanoid } from "nanoid";

const TZ = "Australia/Melbourne";
const NOW = new Date();
const STAGES = [
  { stage: "winter", startMonth: 6, everyDays: null },
  { stage: "buildup", startMonth: 8, everyDays: 21 },
  { stage: "swarm", startMonth: 10, everyDays: 10 },
  { stage: "flow", startMonth: 12, everyDays: 21 },
  { stage: "autumn", startMonth: 3, everyDays: 28 },
] as const;

const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

async function forecast(cell: string, days: [high: number, rain: number, wind: number, rainFrom?: number][]) {
  const today = localDay(NOW, TZ);
  const data: WeatherDay[] = days.map(([high, rain, wind, rainFrom = 8], i) => ({
    date: addDays(today, i),
    hours: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((hour) => {
      const wet = rain > 0 && hour >= rainFrom;
      return { hour, temp: high, rain: wet ? rain : 0, chance: wet ? 80 : 10, wind };
    }),
  }));
  await prisma.weather.upsert({
    where: { cell_kind: { cell, kind: "forecast" } },
    create: { cell, kind: "forecast", data: data as object[], fetchedAt: NOW },
    update: { data: data as object[], fetchedAt: NOW },
  });
}

/** Two sites, five living colonies, one that died, spare parts and a blank tag. */
export async function createDemoGroup() {
  const group = await createGroup({
    name: "Demo bees",
    timezone: TZ,
    members: [
      { name: "Alex", colour: "#e11d48" },
      { name: "Sam", colour: "#2563eb" },
    ],
  });
  const groupId = group.id;
  const actor = { memberId: group.members[0].id };
  const types = Object.fromEntries((await prisma.hiveType.findMany({ where: { groupId } })).map((t) => [t.key, t.id]));
  const questions = Object.fromEntries((await prisma.question.findMany({ where: { groupId } })).map((q) => [q.key, q.id]));

  const home = await createSite(groupId, { name: "Home site", timezone: TZ, lat: -37.8, lon: 145, stages: [...STAGES] });
  const creek = await createSite(groupId, { name: "Creek site", timezone: TZ, lat: -37.6, lon: 145.3, stages: [...STAGES] });
  await forecast(weatherCell(-37.8, 145), [[24, 0, 12], [27, 0, 14], [19, 6, 18], [21, 0, 34], [25, 0, 10], [37, 0, 15], [28, 3, 12, 14]]);
  await forecast(weatherCell(-37.6, 145.3), [[22, 0, 38], [26, 0, 12], [18, 8, 20], [20, 0, 33], [24, 0, 11], [36, 0, 15], [27, 0, 13]]);

  /** Record an event as if it had been sent on the day. */
  const at = async <T extends HiveEventType>(days: number, type: T, colonyId: string | null, data: EventData<T>) => {
    const event = { clientId: nanoid(), type, at: ago(days).toISOString(), colonyId, data } as unknown as HiveEventInput;
    await recordEvent(event, { groupId, actor, now: ago(days) });
  };
  const inspect = (days: number, colonyId: string, answers: Record<string, unknown>, nextNote?: string) =>
    saveInspection(
      {
        clientId: nanoid(),
        colonyId,
        startedAt: ago(days).toISOString(),
        inspectedAt: ago(days).toISOString(),
        nextNote,
        answers: Object.entries(answers).map(([key, value]) => ({ questionId: questions[key], value: value as string, origin: "observed" as const })),
      },
      { groupId, actor, now: ago(days) },
    );

  const id = Object.fromEntries(
    ["banksia", "wattle", "sugarbag", "grevillea", "waratah", "acacia", "q1", "q2", "q3", "qw", "qt"].map((k) => [k, nanoid()]),
  );
  const assets: Record<string, string> = {};
  /** A new part, or the one already registered under this number. */
  const part = (
    code: string,
    kind: "box" | "base" | "lid" | "flowSuper",
    type: string,
    frames?: number,
    depth?: "deep" | "ideal" | "custom",
    role?: "brood" | "honey",
  ) => {
    if (assets[code]) return { assetId: assets[code], role };
    assets[code] = nanoid();
    return { assetId: assets[code], role, asset: { id: assets[code], code, kind, typeId: types[type], frames, depth } };
  };

  // The first generation. Acacia died in winter, and her queen with it.
  await at(820, "colony.started", id.acacia, {
    colony: { id: id.acacia, name: "Acacia", typeId: types.langstroth, siteId: home.id },
    parts: [part("001", "base", "langstroth"), part("002", "box", "langstroth", 8, "deep", "brood"), part("003", "lid", "langstroth")],
    queen: { id: id.q1, name: "Acacia 2024", origin: "bought", year: 2024, mark: "green", breeder: "Local breeder", line: "Italian" },
  });

  await at(430, "colony.started", id.wattle, {
    colony: { id: id.wattle, name: "Wattle", typeId: types.flow, siteId: home.id },
    parts: [
      part("004", "base", "flow"),
      part("005", "box", "flow", 8, "deep", "brood"),
      part("022", "box", "langstroth", 8, "deep", "honey"),
      part("006", "lid", "flow"),
    ],
    queen: { id: id.qw, name: "Wattle 2025", origin: "swarm", year: 2025 },
  });

  // Her daughter was reared in Banksia from Acacia's eggs.
  await at(400, "colony.started", id.banksia, {
    colony: { id: id.banksia, name: "Banksia", typeId: types.langstroth, siteId: home.id },
    parts: [part("018", "base", "langstroth"), part("007", "box", "langstroth", 8, "deep", "brood"), part("041", "lid", "langstroth")],
    queen: { id: id.q2, name: "Banksia 2025", origin: "reared", motherId: id.q1, rearedInColonyId: id.acacia, year: 2025, mark: "blue" },
  });
  await at(290, "box.removed", id.wattle, { assetId: assets["022"], to: "storage" });
  await at(289, "box.added", id.wattle, { part: part("008", "flowSuper", "flow", 6, "custom", "honey") });
  await at(288, "box.added", id.banksia, { part: { assetId: assets["022"], role: "brood" } });
  await at(190, "colony.ended", id.acacia, { reason: "died", to: "cleaning" });

  await at(98, "gear.moved", id.banksia, {
    remove: [assets["007"]],
    to: "retired",
    parts: [{ ...part("014", "box", "langstroth", 8, "deep", "brood"), position: 1 }],
  });
  await inspect(98, id.banksia, { eggs: "yes", queen_cells: "none", honey: "low", room: "plenty", chalkbrood: "low", varroa: { seen: "no", test: { method: "wash", count: 0, sampled: 300, rate: 0 } } });
  await at(80, "box.removed", id.banksia, { assetId: assets["022"], to: "storage" });
  await at(79, "asset.cleaned", null, { assetId: assets["022"], method: "Scorched" });

  await at(300, "colony.started", id.sugarbag, {
    colony: { id: id.sugarbag, name: "Sugarbag", typeId: types.sugarbag, siteId: home.id },
    parts: [part("050", "base", "sugarbag"), part("051", "box", "sugarbag", undefined, "custom", "brood"), part("052", "box", "sugarbag", undefined, "custom", "honey"), part("053", "lid", "sugarbag")],
  });
  // Split from Banksia without a queen. The bees reared her daughter.
  await at(81, "colony.split", id.banksia, {
    colony: { id: id.grevillea, name: "Grevillea", typeId: types.nuc, siteId: creek.id },
    parts: [part("011", "base", "nuc"), part("009", "box", "nuc", 5, "deep", "brood"), part("010", "lid", "nuc")],
    queen: "stays",
  });
  await at(60, "queen.changed", id.grevillea, {
    queen: { id: id.q3, name: "Grevillea 2026", origin: "reared", motherId: id.q2, rearedInColonyId: id.grevillea, year: 2026, mark: "white" },
  });
  await at(140, "colony.started", id.waratah, {
    colony: { id: id.waratah, name: "Waratah", typeId: types.topbar, siteId: creek.id },
    parts: [part("060", "base", "topbar"), part("061", "box", "topbar", 9, "custom", "brood"), part("062", "lid", "topbar")],
    queen: { id: id.qt, name: "Waratah 2025", origin: "unknown", year: 2025 },
  });
  for (const [code, kind, frames, depth] of [["031", "box", 8, "deep"], ["033", "box", 8, "ideal"], ["044", "lid"], ["046", "base"]] as const) {
    const { asset } = part(code, kind, "langstroth", frames, depth);
    if (asset) await at(60, "asset.registered", null, { asset });
  }

  await at(42, "box.added", id.banksia, { part: part("027", "box", "langstroth", 8, "ideal", "honey") });
  await at(42, "excluder.set", id.banksia, { belowAssetId: assets["027"] });
  const quick = { eggs: "yes", queen_cells: "none", pollen: "medium", brood_frames: 5, bee_frames: 7, laying_pattern: "solid", temperament: "calm", swarming: "low" };
  await inspect(42, id.banksia, { ...quick, honey: "low", room: "plenty", small_hive_beetle: "low", chalkbrood: "none", brood_frames: 4 });
  await inspect(21, id.banksia, { ...quick, honey: "medium", room: "filling", small_hive_beetle: "medium", ants: "low" }, "Bring a beetle trap for the top box");
  await inspect(21, id.wattle, { ...quick, honey: "medium", room: "plenty", varroa: { test: { method: "wash", count: 0, sampled: 300, rate: 0 } } });
  await inspect(0, id.wattle, { ...quick, honey: "full", room: "plenty" });
  await inspect(40, id.sugarbag, { entrance: "normal", honey: "medium", room: "plenty" });
  await inspect(45, id.grevillea, { ...quick, honey: "medium", room: "filling", brood_frames: 3, bee_frames: 4, varroa: { test: { method: "wash", count: 1, sampled: 300, rate: 0.3 } } });
  await inspect(24, id.grevillea, { ...quick, honey: "medium", room: "crowded", varroa: { test: { method: "wash", count: 0, sampled: 300, rate: 0 } } });
  await inspect(12, id.waratah, { ...quick, honey: "medium", room: "plenty", varroa: { test: { method: "sugar", count: 0, sampled: 300, rate: 0 } } });

  const sensor = async (colonyId: string, metric: string, label: string, unit: string, values: number[], daysBetween: number) => {
    const last = values.length - 1;
    const minutesAgo = 12 / 1440;
    await prisma.sensor.create({
      data: {
        colonyId,
        metric,
        label,
        unit,
        lastValue: values[last],
        lastAt: ago(minutesAgo),
        readings: { create: values.map((value, i) => ({ value, at: ago(minutesAgo + (last - i) * daysBetween) })) },
      },
    });
  };
  await sensor(id.banksia, "weight", "Weight", "kg", [37.8, 37.9, 38.9, 39.5, 40.3, 41.2], 4.2);
  await sensor(id.banksia, "broodTemp", "Brood temp", "°C", [34.6, 34.7, 34.9, 34.8, 34.7, 34.8], 4.2);
  await sensor(id.banksia, "humidity", "Humidity", "%", [58, 60, 63, 62, 60, 61], 4.2);
  await sensor(id.wattle, "broodTemp", "Brood temp", "°C", [34.8, 34.9, 35, 34.9], 5);

  const tags = await createTags(groupId, { assetIds: Object.values(assets), blank: 1 });
  return { groupId, memberId: actor.memberId, colonies: id, tags };
}
