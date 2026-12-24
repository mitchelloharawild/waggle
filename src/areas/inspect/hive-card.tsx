"use client";

/** The hive drawn part by part, with its queen below. */
import { useTranslations } from "next-intl";
import { AppLink } from "@/components/app/navigation";
import { hivePieces, PieceDrawing } from "@/components/hive/hive-drawing";
import { Card } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { stackOf } from "@/lib/hive/events";
import type { ColonyRow, HiveTypeRow } from "@/lib/hive/types";
import { useAssetName, useDates } from "./text";

/** Room for the two lines beside a box. */
const LABEL_HEIGHT = 36;
const WIDTH = 140;
const WIDE = 168;

export function HiveCard({ colony, type, timezone, children }: { colony: ColonyRow; type: HiveTypeRow | null; timezone: string; children?: React.ReactNode }) {
  const t = useTranslations("inspect.hive");
  const { data } = useHive();
  const { hive } = data;
  const name = useAssetName();
  const dates = useDates(timezone);
  const stack = stackOf(hive, colony.id).flatMap((placement) => {
    const asset = hive.assets.find((a) => a.id === placement.assetId);
    return asset ? [{ placement, asset }] : [];
  });
  const excluder = hive.excluders.find((e) => e.colonyId === colony.id && !e.toAt);
  const pieces = hivePieces(
    stack.map(({ placement, asset }) => ({
      id: placement.id,
      asset,
      drawing: data.types.find((x) => x.id === asset.typeId)?.drawing ?? "custom",
    })),
    excluder?.belowPlacementId ?? null,
  );
  const isBox = (id: string) => stack.some((s) => s.placement.id === id && (s.asset.kind === "box" || s.asset.kind === "flowSuper"));
  const width = pieces.some((p) => isBox(p.id) && p.height < LABEL_HEIGHT) ? WIDE : WIDTH;
  const frames = [...new Set(stack.flatMap((s) => (s.asset.kind === "box" && s.asset.frames ? [s.asset.frames] : [])))];
  const typeName = type?.name ?? "";
  const others = stack.filter((s) => s.asset.kind === "other");
  return (
    <Card
      title={t("title")}
      aside={
        <AppLink href={`/groups/${data.group.id}/colonies/${colony.id}/edit`} aria-label={t("editNamed")} className="-my-2 -mr-2 inline-flex min-h-11 items-center px-2 text-base font-bold text-foreground underline">
          {t("edit")}
        </AppLink>
      }
    >
      <p className="-mt-2 text-sm text-muted-foreground">{frames.length ? t("typeFrames", { type: typeName, frames: frames.join(t("and")) }) : typeName}</p>
      {stack.length === 0 && <p>{t("empty")}</p>}
      <ul>
        {pieces.map((piece) => {
          const part = stack.find((s) => s.placement.id === piece.id);
          return (
            <li key={piece.id} className="flex items-center gap-3.5">
              <PieceDrawing piece={piece} width={width} />
              <div className="flex min-w-0 flex-col justify-center text-sm leading-[18px]" style={{ height: (piece.height * width) / WIDTH }}>
                {!part && <span className="text-muted-foreground">{t("excluder")}</span>}
                {part && <strong className={isBox(piece.id) ? "text-base leading-[18px]" : undefined}>{name(part.asset)}</strong>}
                {part && isBox(piece.id) && (
                  <span>{t("placed", { date: dates.date(part.placement.fromAt) })}</span>
                )}
              </div>
            </li>
          );
        })}
        {others.map(({ placement, asset }) => (
          <li key={placement.id}>{name(asset)}</li>
        ))}
      </ul>
      {children}
    </Card>
  );
}
