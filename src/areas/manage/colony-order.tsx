"use client";

/** The hives of a site, to put in the order they stand. */
import { ChevronDownIcon, ChevronUpIcon, GripIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Card } from "@/components/hive/screen";
import { useDragOrder } from "@/components/hive/use-drag-order";
import type { ColonyRow } from "@/lib/hive/types";
import { movedBy } from "@/lib/hive/site-order";
import { cn } from "@/lib/utils";

const ROW = 56;
const GAP = 6;

export function ColonyOrder({ colonies, order, onChange }: { colonies: ColonyRow[]; order: string[]; onChange: (order: string[]) => void }) {
  const t = useTranslations("manage.site");
  const name = (id: string) => colonies.find((c) => c.id === id)?.name ?? "";
  const [said, setSaid] = useState("");
  const { list, lifted, press, nudge, menu } = useDragOrder<string[], HTMLOListElement>({
    value: order,
    onChange,
    step: (value, id, way) => {
      const next = movedBy(value, id, way === "up" ? -1 : 1);
      return next && { value: next, far: ROW + GAP };
    },
  });
  const move = (id: string, way: "up" | "down") => {
    nudge(id, way, [way, way === "up" ? "down" : "up"].map((w) => `[data-move="${id}-${w}"]`));
    setSaid(t("orderMoved", { name: name(id), place: order.indexOf(id) + (way === "up" ? 0 : 2), count: order.length }));
  };
  return (
    <Card title={t("order")}>
      <p className="text-sm text-muted-foreground">{t("orderHint")}</p>
      <ol ref={list} aria-label={t("order")} className="flex flex-col select-none" style={{ gap: GAP }}>
        {order.map((id, i) => {
          const up = lifted?.id === id;
          return (
            <li
              key={id}
              className={cn("relative flex items-center rounded-lg border bg-card", up && "z-10 bg-secondary shadow-lg")}
              style={{ height: ROW, transform: up ? `translateY(${lifted.dy}px)` : undefined }}
            >
              <span
                data-part={id}
                onPointerDown={(e) => press(id, e)}
                onContextMenu={menu}
                className={cn("flex h-full min-w-0 flex-1 touch-pan-y items-center gap-2.5 pl-2.5 [-webkit-touch-callout:none]", up ? "cursor-grabbing" : "cursor-grab")}
              >
                <GripIcon aria-hidden className="size-5 flex-none text-muted-foreground" />
                <strong className="truncate">{name(id)}</strong>
              </span>
              {(["up", "down"] as const).map((way) => {
                const Icon = way === "up" ? ChevronUpIcon : ChevronDownIcon;
                return (
                  <button
                    key={way}
                    type="button"
                    data-move={`${id}-${way}`}
                    aria-label={t(way === "up" ? "orderUp" : "orderDown", { name: name(id) })}
                    disabled={i === (way === "up" ? 0 : order.length - 1)}
                    onClick={() => move(id, way)}
                    className="flex size-12 flex-none cursor-pointer items-center justify-center disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <Icon aria-hidden className="size-6" />
                  </button>
                );
              })}
            </li>
          );
        })}
      </ol>
      <p role="status" className="sr-only">
        {said}
      </p>
    </Card>
  );
}
