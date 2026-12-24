"use client";

/** The latest sensor readings. Only what the colony has is shown; a tap on a value opens its graph. */
import { useNow, useTranslations } from "next-intl";
import { useState } from "react";
import { flushSync } from "react-dom";
import { Card } from "@/components/hive/screen";
import type { SensorRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { useDates } from "./text";
import { TrendLine } from "./trend-line";

const STALE_MS = 6 * 3_600_000;
/** Fewer readings than this make no useful line. */
const MIN_POINTS = 4;
export function SensorsCard({ sensors, lastInspected, timezone }: { sensors: SensorRow[]; lastInspected: string | null; timezone: string }) {
  const t = useTranslations("inspect.sensors");
  const dates = useDates(timezone);
  const now = useNow();
  const value = useReading();
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = sensors.filter((s) => s.lastValue !== null && s.lastAt !== null);
  if (shown.length === 0) return null;
  const ages = new Set(shown.map((s) => dates.ago(s.lastAt!)));
  const stale = (s: SensorRow) => now.getTime() - Date.parse(s.lastAt!) > STALE_MS;
  const drawable = (s: SensorRow) => s.points.length >= MIN_POINTS;
  const chart = shown.find((s) => s.id === openId && drawable(s));

  /** Open, switch or close the graph above the values, keeping the tapped value under the finger. */
  const toggle = (button: HTMLElement, id: string) => {
    const before = button.getBoundingClientRect().top;
    flushSync(() => setOpenId(openId === id ? null : id));
    window.scrollBy({ top: button.getBoundingClientRect().top - before, behavior: "instant" });
  };

  return (
    <Card title={t("title")} aside={ages.size === 1 && !stale(shown[0]) ? [...ages][0] : undefined}>
      <div id="sensor-graph">{chart && <Graph sensor={chart} lastInspected={lastInspected} timezone={timezone} end={stale(chart) ? dates.date(chart.lastAt!) : t("now")} />}</div>
      <ul className="grid grid-cols-3 gap-2">
        {shown.map((s) => {
          const reading = (
            <>
              <span className="block text-xl leading-snug font-bold">{value(s, s.lastValue!)}</span>
              <span className="block text-sm text-muted-foreground">{s.label}</span>
              {stale(s) ? (
                <span className="block text-sm font-bold text-problem">{t("stale", { age: dates.ago(s.lastAt!) })}</span>
              ) : (
                ages.size > 1 && <span className="block text-sm text-muted-foreground">{dates.ago(s.lastAt!)}</span>
              )}
            </>
          );
          const open = s.id === chart?.id;
          return (
            <li key={s.id}>
              {drawable(s) ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls="sensor-graph"
                  onClick={(e) => toggle(e.currentTarget, s.id)}
                  className={cn("h-full w-full rounded-[10px] border p-2.5 text-left", open ? "border-foreground ring-1 ring-foreground" : "border-input")}
                >
                  {reading}
                </button>
              ) : (
                <div className="p-2.5">{reading}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** One sensor over time, with its range and what changed since the last inspection. */
function Graph({ sensor, lastInspected, timezone, end }: { sensor: SensorRow; lastInspected: string | null; timezone: string; end: string }) {
  const t = useTranslations("inspect.sensors");
  const dates = useDates(timezone);
  const value = useReading();
  const values = sensor.points.map((p) => p.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const then = lastInspected && sensor.points.filter((p) => Date.parse(p.at) <= Date.parse(lastInspected)).at(-1);
  const change = then ? Math.round((sensor.lastValue! - then.value) * 10) / 10 : null;
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex flex-col">
        <strong>{sensor.label}</strong>
        <span className="text-sm text-muted-foreground">
          {t("range", { high: value(sensor, high), low: value(sensor, low) })}
          {change !== null && ` ${t("change", { direction: change > 0 ? "up" : change < 0 ? "down" : "same", amount: value(sensor, Math.abs(change)) })}`}
        </span>
      </figcaption>
      <TrendLine points={sensor.points.map((p) => ({ at: p.at, y: p.value }))} min={low} max={high} height={90} />
      <div className="flex justify-between text-sm text-muted-foreground">
        <span>{dates.date(sensor.points[0].at)}</span>
        <span>{end}</span>
      </div>
    </figure>
  );
}

/** A reading with its unit. */
function useReading() {
  const t = useTranslations("inspect.sensors");
  return ({ unit }: SensorRow, value: number) => t("value", { value, unit, tight: unit === "%" ? "yes" : "no" });
}
