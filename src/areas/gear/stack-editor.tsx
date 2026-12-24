"use client";

/** The hive drawn part by part, to rearrange by holding and dragging. */
import { GripIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { hivePieces, PieceDrawing } from "@/components/hive/hive-drawing";
import { action, Card } from "@/components/hive/screen";
import { useDragOrder } from "@/components/hive/use-drag-order";
import type { ReleasedStatus, Snapshot } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { addExcluder, canExclude, canMove, EXCLUDER, kindsIn, partOf, putBack, putIn, step, takeOut, type Arrangement } from "./arrange";
import { ReleaseChoice, TextField } from "./fields";
import { PartPicker } from "./part-picker";
import { drawnPart, hasBuiltInEnds } from "./parts";
import { usePartText } from "./text";

const GAP = 6;
const MIN_ROW = 44;

const removeLink = cn(action({ kind: "quiet" }), "self-start text-problem");

export function StackEditor({
  data,
  colonyId,
  value,
  onChange,
  visit,
  initial = null,
}: {
  data: Snapshot;
  colonyId: string;
  value: Arrangement;
  onChange: (value: Arrangement) => void;
  /** Recording what was done, so ask where parts go. Otherwise the record is corrected, numbers too. */
  visit: boolean;
  /** The part selected at first. */
  initial?: string | null;
}) {
  const t = useTranslations("gear.boxes");
  const text = usePartText();
  const [selected, setSelected] = useState(initial);
  const [adding, setAdding] = useState<"box" | "base" | "lid" | null>(null);
  const [to, setTo] = useState<ReleasedStatus>("storage");

  const colony = data.hive.colonies.find((c) => c.id === colonyId)!;
  const type = data.types.find((x) => x.id === colony.typeId);
  const kindOf = kindsIn(data, value);
  const parts = value.order.filter((id) => id !== EXCLUDER).map((id) => partOf(data, value, id));
  const above = value.order[value.order.indexOf(EXCLUDER) + 1];
  const pieces = new Map(hivePieces(parts.map((p) => drawnPart(data.types, p)), value.order.includes(EXCLUDER) ? above : null).map((p) => [p.id, p]));
  const heightOf = (id: string) => Math.max(MIN_ROW, pieces.get(id)?.height ?? 0);
  const has = (kind: string) => value.order.some((id) => kindOf(id) === kind);

  const { list, lifted, press, keys, menu, wasDragged } = useDragOrder<Arrangement, HTMLUListElement>({
    value,
    onChange,
    // The stack counts up from the bottom.
    step: (from, id, way) => {
      const next = step(from.order, kindOf, id, way === "up" ? 1 : -1);
      return next && { value: { ...from, order: next.order }, far: next.past.reduce((sum, other) => sum + heightOf(other) + GAP, 0) };
    },
    onLift: () => setSelected(null),
  });

  const chosen = selected && value.order.includes(selected) ? selected : null;
  const isNew = value.added.some((p) => p.assetId === chosen);
  const rename = (id: string, code: string) =>
    onChange(
      value.added.some((p) => p.assetId === id && p.asset)
        ? { ...value, added: value.added.map((p) => (p.assetId === id ? { ...p, asset: { ...p.asset!, code } } : p)) }
        : { ...value, codes: { ...value.codes, [id]: code } },
    );
  const remove = (id: string) => {
    onChange(takeOut(data, value, id, visit ? to : "storage"));
    setSelected(null);
  };
  const name = (id: string) => (id === EXCLUDER ? t("excluder") : text.name(partOf(data, value, id)));

  if (adding) {
    return (
      <Card title={t(`add.${adding}`)}>
        <PartPicker
          data={data}
          kinds={adding === "box" ? ["box", "flowSuper"] : [adding]}
          typeId={colony.typeId}
          colonyId={colonyId}
          waiting={value.added}
          onPick={(part) => {
            onChange(putIn(data, value, part));
            setAdding(null);
          }}
          onCancel={() => setAdding(null)}
        />
      </Card>
    );
  }
  const ends = (["base", "lid"] as const).filter((kind) => !has(kind) && !(type && hasBuiltInEnds(type.drawing)));
  return (
    <Card>
      {value.order.length === 0 && <p>{t("empty")}</p>}
      <ul ref={list} className="flex flex-col select-none" style={{ gap: GAP }}>
        {value.order.toReversed().map((id) => {
          const piece = pieces.get(id);
          const movable = canMove(kindOf(id));
          const up = lifted?.id === id;
          return (
            <li key={id}>
              <button
                type="button"
                data-part={id}
                aria-pressed={chosen === id}
                aria-label={name(id)}
                aria-describedby={movable ? "stack-hint" : undefined}
                onPointerDown={(e) => press(id, e, movable)}
                onContextMenu={menu}
                onClick={() => {
                  if (!wasDragged()) setSelected(chosen === id ? null : id);
                }}
                onKeyDown={(e) => keys(id, e)}
                className={cn(
                  "relative flex w-full touch-pan-y items-center gap-3.5 rounded-lg text-left [-webkit-touch-callout:none]",
                  movable && "cursor-grab",
                  (up || chosen === id) && "bg-secondary",
                  up && "z-10 cursor-grabbing shadow-lg",
                )}
                style={{ minHeight: heightOf(id), transform: up ? `translateY(${lifted.dy}px)` : undefined }}
              >
                <span className="w-[140px] flex-none">{piece && <PieceDrawing piece={piece} />}</span>
                <span className={cn("min-w-0 flex-1", movable && id !== EXCLUDER ? "font-bold" : "text-sm text-muted-foreground")}>{name(id)}</span>
                {movable && <GripIcon aria-hidden className="mr-2 size-5 flex-none text-muted-foreground" />}
              </button>
            </li>
          );
        })}
      </ul>
      {value.gone.length > 0 && (
        <ul aria-label={t("takenOut")} className="flex flex-col divide-y border-t">
          {value.gone.map(({ assetId }) => {
            const part = text.name(data.hive.assets.find((a) => a.id === assetId)!);
            return (
              <li key={assetId} className="flex min-h-12 items-center gap-3">
                <span className="flex-1 text-sm">{t("isOut", { part })}</span>
                <button type="button" aria-label={t("putBackNamed", { part })} className={action({ kind: "quiet" })} onClick={() => onChange(putBack(data, value, assetId))}>
                  {t("putBack")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-col gap-3 border-t pt-3.5">
        {chosen ? (
          <>
            {chosen === EXCLUDER ? (
              <strong>{t("excluder")}</strong>
            ) : visit ? (
              <strong>{name(chosen)}</strong>
            ) : (
              <TextField label={t("number")} value={partOf(data, value, chosen).code} maxLength={12} onChange={(code) => rename(chosen, code)} />
            )}
            {visit && chosen !== EXCLUDER && !isNew && <ReleaseChoice label={t("goesTo")} value={to} onChange={setTo} />}
            <button type="button" className={removeLink} onClick={() => remove(chosen)}>
              {t(visit ? "takeOut" : "remove", { part: name(chosen) })}
            </button>
          </>
        ) : (
          <>
            <p id="stack-hint" className="text-sm text-muted-foreground">
              {t("hint")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={action({ kind: "plain" })} onClick={() => setAdding("box")}>
                {t("add.box")}
              </button>
              {!type?.stingless && canExclude(data, value) && (
                <button type="button" className={action({ kind: "plain" })} onClick={() => onChange(addExcluder(data, value))}>
                  {t("addExcluder")}
                </button>
              )}
              {ends.map((kind) => (
                <button key={kind} type="button" className={action({ kind: "plain" })} onClick={() => setAdding(kind)}>
                  {t(`add.${kind}`)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
