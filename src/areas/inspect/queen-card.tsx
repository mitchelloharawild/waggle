"use client";

/** The queens of a colony: the one leading it now, and those before her. */
import { useTranslations } from "next-intl";
import { AppLink } from "@/components/app/navigation";
import { action, Card, LinkRow } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { currentQueen } from "@/lib/hive/lineage";
import type { ColonyRow } from "@/lib/hive/types";
import { useDates } from "./text";

export function QueenCard({ colony, timezone }: { colony: ColonyRow; timezone: string }) {
  const t = useTranslations("inspect.queen");
  const { data } = useHive();
  const { hive } = data;
  const dates = useDates(timezone);
  const base = `/groups/${data.group.id}`;
  const queen = currentQueen(hive, colony.id);
  const earlier = hive.reigns
    .filter((r) => r.colonyId === colony.id && r.toAt)
    .sort((a, b) => Date.parse(b.toAt!) - Date.parse(a.toAt!))
    .flatMap((reign) => {
      const past = hive.queens.find((q) => q.id === reign.queenId);
      return past ? [{ reign, past }] : [];
    });
  return (
    <Card title={t("title")}>
      {!queen && <p>{t("none")}</p>}
      {(queen || earlier.length > 0) && (
        <ul className="-my-2 flex flex-col divide-y">
          {queen && (
            <li>
              <LinkRow href={`${base}/queens/${queen.id}`} label={queen.name} hint={[queen.year, queen.mark && t("marked", { mark: queen.mark })].filter(Boolean).join(", ")} />
            </li>
          )}
          {earlier.map(({ reign, past }) => (
            <li key={reign.id}>
              <LinkRow href={`${base}/queens/${past.id}`} label={past.name} hint={t("until", { date: dates.date(reign.toAt!) })} />
            </li>
          ))}
        </ul>
      )}
      {!colony.endedAt && !queen && (
        <AppLink href={`${base}/colonies/${colony.id}/inspect?do=requeen`} className={action({ kind: "plain" })}>
          {t("add")}
        </AppLink>
      )}
      <AppLink href={`${base}/queens`} className={action({ kind: "quiet" })}>
        {t("all")}
      </AppLink>
    </Card>
  );
}
