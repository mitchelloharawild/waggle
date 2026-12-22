"use client";

/** The parts every screen is made of. */
import { cva } from "class-variance-authority";
import { useTranslations } from "next-intl";
import { useEffect, useId } from "react";
import { APP_NAME } from "@/lib/app-name";
import { AppLink } from "@/components/app/navigation";
import { cn } from "@/lib/utils";

/** Honey header and page body. `eyebrow` is the small line above the title, `link` the one on its right. */
export function Screen({
  title,
  eyebrow,
  link,
  children,
  detail,
}: {
  title: string;
  eyebrow?: React.ReactNode;
  link?: { href: string; label: string };
  /** The line under the title. */
  detail?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`;
  }, [title]);
  return (
    <>
      <header data-print-hide className="bg-honey text-ink">
        <div className="mx-auto flex max-w-xl flex-col gap-1.5 px-4 pt-[max(20px,env(safe-area-inset-top))] pb-4">
          <div className="flex min-h-7 items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{eyebrow}</span>
            {link && (
              <AppLink href={link.href} className="flex-none py-2 font-bold underline">
                {link.label}
              </AppLink>
            )}
          </div>
          <h1 className="text-[30px] leading-[1.1] font-bold break-words">{title}</h1>
          {detail && <div>{detail}</div>}
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3.5 px-4 pt-3.5 pb-24">{children}</div>
    </>
  );
}

/** White card with an optional heading and a note on its right. */
export function Card({
  title,
  aside,
  tone = "plain",
  className,
  children,
}: {
  title?: string;
  aside?: React.ReactNode;
  tone?: "plain" | "problem";
  className?: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={title ? id : undefined}
      className={cn(
        "flex flex-col gap-3 rounded-[14px] border p-4",
        tone === "problem" ? "border-problem bg-problem-soft" : "bg-card",
        className,
      )}
    >
      {title && (
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={id} className="text-lg leading-snug font-bold">
            {title}
          </h2>
          {aside && <span className="text-sm text-muted-foreground">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A heading that opens its contents, with a one-line summary. */
export function CollapsedSection({
  title,
  summary,
  problem = false,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  /** Shows the summary in red. */
  problem?: boolean;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section className="flex flex-col gap-3 rounded-[14px] border bg-card p-4">
      <h2>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex min-h-12 w-full items-center gap-2.5 text-left">
          <span className="flex-1">
            <span className="text-lg leading-snug font-bold">{title}</span>
            <br />
            <span className={cn("text-sm", problem ? "font-bold text-problem" : "text-muted-foreground")}>{summary}</span>
          </span>
          <span aria-hidden className="text-[26px] leading-none">
            {open ? "−" : "+"}
          </span>
        </button>
      </h2>
      <div id={id} hidden={!open}>
        {open && children}
      </div>
    </section>
  );
}

/** Buttons and button-like links: `main` is the one action of a screen. */
export const action = cva(
  "flex cursor-pointer items-center justify-center gap-2 rounded-[14px] text-center font-bold no-underline disabled:cursor-not-allowed disabled:opacity-60",
  {
    variants: {
      kind: {
        main: "min-h-[60px] w-full bg-action px-4 text-[19px] text-action-foreground",
        plain: "min-h-[52px] border border-input bg-card px-4 text-foreground",
        chosen: "min-h-[52px] border-2 border-foreground bg-foreground px-4 text-background",
        quiet: "min-h-11 px-2 text-foreground underline",
      },
    },
    defaultVariants: { kind: "main" },
  },
);

/** Shown while this phone's copy is being read. */
export function LoadingScreen() {
  const t = useTranslations("hive.app");
  return (
    <div className="flex flex-1 flex-col" aria-busy="true">
      <div className="h-32 bg-honey" />
      <p className="p-4 text-muted-foreground">{t("loading")}</p>
    </div>
  );
}

/** A full-page message with an optional way out. */
export function MessageScreen({ title, body, children }: { title: string; body?: string; children?: React.ReactNode }) {
  const t = useTranslations("hive.app");
  return (
    <Screen title={title} link={{ href: "/", label: t("home") }}>
      {body && <p>{body}</p>}
      {children}
    </Screen>
  );
}
