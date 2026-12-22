"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { ApiTokensSection } from "@/components/integrations/api-tokens-section";
import { IntegrationsContext } from "@/components/integrations/shared";
import { WebhooksSection } from "@/components/integrations/webhooks-section";
import { useGroup, useGroupId } from "@/components/group/group-context";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useTRPC } from "@/trpc/client";

export function IntegrationsView() {
  const t = useTranslations("integrations");
  const trpc = useTRPC();
  const groupId = useGroupId();
  const [pin, setPin] = useState("");
  const group = useGroup();
  const info = useQuery(trpc.integrations.info.queryOptions({ groupId }));
  const ctx = useMemo(() => ({ groupId, pin }), [groupId, pin]);

  return (
    <IntegrationsContext.Provider value={ctx}>
      <div className="flex flex-col gap-6">
        <p className="text-sm text-muted-foreground">{t("intro")}</p>

        {!info.data ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <>
            {group.hasSettingsPin && (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/40 p-3">
                <Label htmlFor="integrations-pin">{t("pin.label")}</Label>
                <p className="text-xs text-muted-foreground">{t("pin.help")}</p>
                <Input
                  id="integrations-pin"
                  className="max-w-40"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={t("pin.placeholder")}
                  value={pin}
                  maxLength={8}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            )}
            <ApiTokensSection apiBase={info.data.apiBase} />
            <WebhooksSection />
            <p className="text-xs text-muted-foreground">{t("docsHint")}</p>
          </>
        )}
      </div>
    </IntegrationsContext.Provider>
  );
}
