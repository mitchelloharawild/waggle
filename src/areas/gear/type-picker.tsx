"use client";

/** The hive type picker (screen 13): each type drawn, with its usual sizes. */
import { useTranslations } from "next-intl";
import { HiveDrawing, type DrawnPart } from "@/components/hive/hive-drawing";
import type { HiveDrawing as DrawingName, HiveTypeRow } from "@/lib/hive/types";
import { hasBuiltInEnds, startingSize, type Size } from "./parts";

export interface TypeChoice {
  typeId: string;
  size: Size;
}

/** Langstroth boxes come in several widths, so each gets a card. */
const WIDTHS: Partial<Record<DrawingName, number[]>> = { langstroth: [8, 9, 10] };

/** Boxes in the example of each type. */
const EXAMPLE_BOXES: Partial<Record<DrawingName, number>> = { warre: 3, sugarbag: 2 };

/** An example hive of one type. */
export function exampleParts(drawing: DrawingName, size: Size): DrawnPart[] {
  const part = (id: string, kind: DrawnPart["asset"]["kind"], role: DrawnPart["role"] = null): DrawnPart => ({ id, drawing, role, asset: { kind, ...size } });
  const boxes = Array.from({ length: EXAMPLE_BOXES[drawing] ?? 1 }, (_, i) => part(`box${i}`, "box", drawing === "sugarbag" && i === 0 ? "brood" : null));
  const flow = drawing === "flow" ? [{ ...part("flow", "flowSuper"), asset: { kind: "flowSuper" as const, frames: 6, depth: null } }] : [];
  if (hasBuiltInEnds(drawing)) return boxes;
  return [part("base", "base"), ...boxes, ...flow, part("lid", "lid")];
}

export function TypePicker({ types, onPick }: { types: HiveTypeRow[]; onPick: (choice: TypeChoice) => void }) {
  const t = useTranslations("gear.types");
  const cards = types
    .filter((type) => !type.archivedAt)
    .flatMap((type) => {
      const size = startingSize(type.drawing);
      return (WIDTHS[type.drawing] ?? [size.frames]).map((frames) => ({ type, size: { ...size, frames } }));
    });
  return (
    <ul className="grid grid-cols-2 gap-2.5">
      {cards.map(({ type, size }) => (
        <li key={`${type.id}-${size.frames}`} className="flex">
          <button type="button" onClick={() => onPick({ typeId: type.id, size })} className="flex flex-1 flex-col items-center justify-end gap-2 rounded-[14px] border bg-card px-2 py-3.5 text-center">
            {type.drawing === "custom" ? (
              <svg aria-hidden viewBox="0 0 140 100" width={120} height={86}>
                <rect x={30} y={20} width={80} height={70} rx={4} fill="var(--drawing-box)" stroke="var(--drawing-line)" strokeWidth={2} />
                <path d="M70 38v34M53 55h34" stroke="var(--drawing-line)" strokeWidth={4} />
              </svg>
            ) : (
              <HiveDrawing parts={exampleParts(type.drawing, size)} scale={0.8} />
            )}
            <span className="text-sm">
              <strong className="text-base">{type.name}</strong>
              <br />
              {t(type.drawing, { frames: size.frames ?? 0 })}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
