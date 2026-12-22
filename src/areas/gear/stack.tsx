"use client";

/** Hives drawn from the snapshot, whole or part by part with places to choose. */
import { useFormatter, useTranslations } from "next-intl";
import { HiveDrawing, hivePieces, PieceDrawing } from "@/components/hive/hive-drawing";
import { action } from "@/components/hive/screen";
import { mixedFrames } from "@/lib/hive/resolve";
import type { Snapshot } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { stackParts, type StackPart } from "./changes";
import { drawnHive, drawnPart } from "./parts";
import { usePartText } from "./text";

/** A colony's hive with its name and boxes below it. */
export function HiveFigure({ data, colonyId, title, empty }: { data: Snapshot; colonyId: string; title: string; empty: string }) {
  const text = usePartText();
  const { parts, excluderBelow } = drawnHive(data, colonyId);
  const boxes = stackParts(data.hive, colonyId).filter((p) => p.asset.kind !== "base" && p.asset.kind !== "lid");
  return (
    <figure className="flex min-w-0 flex-1 flex-col items-center justify-end gap-2 text-center">
      {parts.length > 0 ? <HiveDrawing parts={parts} excluderBelow={excluderBelow} /> : <p className="text-sm text-muted-foreground">{empty}</p>}
      <figcaption className="text-sm">
        <strong className="text-base break-words">{title}</strong>
        {boxes.toReversed().map((p) => (
          <span key={p.asset.id} className="block">
            {text.name(p.asset)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Two hives side by side, with an arrow when one becomes the other. */
export function HivePair({ children, arrow = false }: { children: [React.ReactNode, React.ReactNode]; arrow?: boolean }) {
  return (
    <div className="flex items-end justify-between gap-1.5">
      {children[0]}
      {arrow && (
        <svg aria-hidden viewBox="0 0 30 30" className="mb-16 size-[30px] flex-none">
          <path d="M2 15h24M17 6l9 9-9 9" fill="none" stroke="var(--drawing-line)" strokeWidth={3} />
        </svg>
      )}
      {children[1]}
    </div>
  );
}

/** Says when boxes of different frame counts are stacked. Never blocks saving. */
export function MixedWarning({ data, colonyId }: { data: Snapshot; colonyId: string }) {
  const t = useTranslations("gear.stack");
  const format = useFormatter();
  const counts = mixedFrames(stackParts(data.hive, colonyId).map((p) => p.asset));
  if (counts.length === 0) return null;
  return <p className="rounded-[10px] border border-problem bg-problem-soft p-3 text-sm font-bold text-problem">{t("mixed", { counts: format.list(counts.map(String)) })}</p>;
}

/**
 * The hive part by part, with a button in each gap. A gap is numbered by the
 * part above it, counting from 0 at the bottom.
 */
export function StackPicker({
  data,
  stack,
  value,
  onChange,
  labels,
  ends = false,
  mark,
}: {
  data: Snapshot;
  stack: StackPart[];
  value: number | null;
  onChange: (gap: number) => void;
  labels: { place: string; here: string };
  /** Also offer the top and bottom of a hive without a lid or base. */
  ends?: boolean;
  /** Drawn in the chosen gap. */
  mark?: React.ReactNode;
}) {
  const t = useTranslations("gear.stack");
  const text = usePartText();
  const pieces = new Map(hivePieces(stack.map((p) => drawnPart(data.types, p.asset, p.role))).map((p) => [p.id, p]));
  const where = (gap: number) => {
    const above = stack[gap] && text.inStack(stack[gap].asset);
    const below = stack[gap - 1] && text.inStack(stack[gap - 1].asset);
    if (above && below) return t("between", { above, below });
    return above ? t("below", { part: above }) : t("above", { part: below ?? "" });
  };
  const offered = (gap: number) => {
    if (gap > 0 && gap < stack.length) return true;
    if (!ends) return false;
    return gap === 0 ? stack[0]?.asset.kind !== "base" : stack.at(-1)?.asset.kind !== "lid";
  };
  const gapRow = (gap: number) =>
    offered(gap) && (
      <div className="flex min-h-[60px] items-center gap-3.5">
        <div className="w-[140px] flex-none">{value === gap && mark}</div>
        <button type="button" aria-pressed={value === gap} aria-label={where(gap)} onClick={() => onChange(gap)} className={cn(action({ kind: value === gap ? "chosen" : "plain" }), "flex-1 rounded-[10px] px-2")}>
          {value === gap ? labels.here : labels.place}
        </button>
      </div>
    );
  return (
    <div>
      {gapRow(stack.length)}
      {stack.map((_, i) => stack.length - 1 - i).map((i) => {
        const { asset, role } = stack[i];
        const piece = pieces.get(asset.id);
        return (
          <div key={asset.id}>
            <PartLine label={text.inStack(asset)} role={role}>
              {piece && <PieceDrawing piece={piece} />}
            </PartLine>
            {gapRow(i)}
          </div>
        );
      })}
    </div>
  );
}

/** One part's drawing with its name and what it holds. */
function PartLine({ label, role, children }: { label: string; role: StackPart["role"]; children: React.ReactNode }) {
  const roles = useTranslations("hive.roles");
  return (
    <div className="flex items-center gap-3.5">
      <div className="w-[140px] flex-none">{children}</div>
      <div className="min-w-0 text-sm leading-[18px]">
        {role ? <strong className="text-base">{label}</strong> : <span className="text-muted-foreground">{label}</span>}
        {role && <span className="block">{roles(role)}</span>}
      </div>
    </div>
  );
}

/** The line that stands for a queen excluder. */
export function ExcluderMark() {
  const t = useTranslations("hive");
  return (
    <svg role="img" aria-label={t("excluder")} viewBox="0 0 140 10" width={140} height={10} className="block">
      <line x1={18} x2={122} y1={5} y2={5} stroke="var(--drawing-line)" strokeWidth={4} />
    </svg>
  );
}

/** Choose where the excluder sits: directly below a part, or nowhere. */
export function ExcluderPicker({ data, stack, value, onChange }: { data: Snapshot; stack: StackPart[]; value: string | null; onChange: (assetId: string | null) => void }) {
  const t = useTranslations("gear.excluder");
  const gap = stack.findIndex((p) => p.asset.id === value);
  return (
    <>
      <StackPicker data={data} stack={stack} value={gap < 0 ? null : gap} onChange={(g) => onChange(stack[g].asset.id)} labels={{ place: t("place"), here: t("here") }} mark={<ExcluderMark />} />
      <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={action({ kind: "plain" })}>
        {t("remove")}
      </button>
      {value === null && <p className="text-center">{t("none")}</p>}
    </>
  );
}
