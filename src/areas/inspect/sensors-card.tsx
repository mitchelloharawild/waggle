"use client";

/** The latest sensor readings. Only what the colony has is shown. */
import { useNow, useTranslations } from "next-intl";
import { Card } from "@/components/hive/screen";
import type { SensorRow } from "@/lib/hive/types";
import { useDates } from "./text";
import { TrendLine } from "./trend-line";

const STALE_MS = 6 * 3_600_000;
/** Fewer readings than this make no useful line. */
const MIN_POINTS = 4;
/** Drawn first when a colony has it. */
const MAIN_METRIC = "weight";

export function SensorsCard({ sensors, lastInspected, timezone }: { sensors: SensorRow[]; lastInspected: string | null; timezone: string }) {
  const t = useTranslations("inspect.sensors");
  const dates = useDates(timezone);
  const now = useNow();
  const shown = sensors.filter((s) => s.lastValue !== null && s.lastAt !== null);
  if (shown.length === 0) return null;
  const ages = new Set(shown.map((s) => dates.ago(s.lastAt!)));
  const stale = (s: SensorRow) => now.getTime() - Date.parse(s.lastAt!) > STALE_MS;
  const drawable = shown.filter((s) => s.points.length >= MIN_POINTS);
  const chart = drawable.find((s) => s.metric === MAIN_METRIC) ?? drawable[0];
  const values = chart?.points.map((p) => p.value) ?? [];
  const then = lastInspected && chart?.points.filter((p) => Date.parse(p.at) <= Date.parse(lastInspected)).at(-1);
  const change = chart && then ? Math.round((chart.lastValue! - then.value) * 10) / 10 : null;
  return (
    <Card title={t("title")} aside={ages.size === 1 && !stale(shown[0]) ? [...ages][0] : undefined}>
      <ul className="grid grid-cols-3 gap-3">
        {shown.map((s) => (
          <li key={s.id}>
            <span className="block text-xl font-bold">{t("value", { value: s.lastValue!, unit: s.unit, tight: s.unit === "%" ? "yes" : "no" })}</span>
            <span className="block text-sm text-muted-foreground">{s.label}</span>
            {stale(s) ? (
              <span className="block text-sm font-bold text-problem">{t("stale", { age: dates.ago(s.lastAt!) })}</span>
            ) : (
              ages.size > 1 && <span className="block text-sm text-muted-foreground">{dates.ago(s.lastAt!)}</span>
            )}
          </li>
        ))}
      </ul>
      {chart && (
        <figure className="flex flex-col gap-2">
          <TrendLine points={chart.points.map((p) => ({ at: p.at, y: p.value }))} min={Math.min(...values)} max={Math.max(...values)} />
          <figcaption className="text-sm text-muted-foreground">
            {change !== null
              ? t("change", { label: chart.label, direction: change > 0 ? "up" : change < 0 ? "down" : "same", amount: Math.abs(change), unit: chart.unit })
              : t("since", { label: chart.label, date: dates.date(chart.points[0].at) })}
          </figcaption>
        </figure>
      )}
    </Card>
  );
}
