"use client";

/** The parts every screen is made of. */
import { cva } from "class-variance-authority";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId } from "react";
import { APP_NAME } from "@/lib/app-name";
import { AppLink } from "@/components/app/navigation";
import { cn } from "@/lib/utils";

/** One line of a list of screens, with what is behind it. */
export function LinkRow({ href, label, hint, icon }: { href: string; label: string; hint?: string; icon?: React.ReactNode }) {
  return (
    <AppLink href={href} className="flex min-h-14 items-center gap-3 py-2 no-underline">
      {icon}
      <span className="min-w-0 flex-1">
        <strong className="break-words">{label}</strong>
        {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
      </span>
      <ChevronRightIcon aria-hidden className="size-5 flex-none text-muted-foreground" />
    </AppLink>
  );
}

/** Honey header and page body. `link` goes back, on the left. `side` leads elsewhere, on the right. `eyebrow` is a small line above the title. */
export function Screen({
  title,
  eyebrow,
  link,
  side,
  children,
  detail,
  footer,
  wide = false,
}: {
  title: string;
  eyebrow?: React.ReactNode;
  link?: { href: string; label: string };
  side?: { href: string; label: string };
  /** The line under the title. */
  detail?: React.ReactNode;
  /** Stays at the bottom of the window. */
  footer?: React.ReactNode;
  /** Uses the width of a large window. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`;
  }, [title]);
  const width = wide ? "max-w-xl lg:max-w-5xl" : "max-w-xl";
  const heading = <h1 className="min-w-0 flex-1 text-[28px] leading-[1.1] font-bold break-words">{title}</h1>;
  const beside = side && (
    <AppLink href={side.href} className="-mr-2 flex min-h-11 flex-none items-center px-2 font-bold underline">
      {side.label}
    </AppLink>
  );
  return (
    <>
      <header data-print-hide className="bg-honey text-ink">
        <div className={cn("mx-auto flex flex-col px-4 pt-[max(6px,env(safe-area-inset-top))] pb-3", width)}>
          {link && (
            <div className="flex items-center justify-between gap-3">
              <AppLink href={link.href} className="-ml-2 flex min-h-11 min-w-0 items-center gap-0.5 pr-2 font-bold">
                <ChevronLeftIcon aria-hidden className="size-6 flex-none" />
                <span className="truncate underline">{link.label}</span>
              </AppLink>
              {beside ?? (eyebrow && <span className="min-w-0 truncate text-sm">{eyebrow}</span>)}
            </div>
          )}
          {eyebrow && (!link || side) && <span className={cn("text-sm", !link && "pt-2.5")}>{eyebrow}</span>}
          {link ? (
            heading
          ) : (
            <div className="flex min-h-11 items-center justify-between gap-3">
              {heading}
              {beside}
            </div>
          )}
          {detail && <div className="pt-1">{detail}</div>}
        </div>
      </header>
      <div className={cn("mx-auto flex w-full flex-1 flex-col gap-3.5 px-4 pt-3.5 pb-24", width)}>{children}</div>
      {footer && <BottomBar>{footer}</BottomBar>}
    </>
  );
}

/** Stays at the bottom of the window. */
export function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <div data-print-hide data-bottom-bar className="sticky bottom-0 z-30 border-t bg-background">
      <div className="mx-auto max-w-xl px-4 pt-2.5 pb-[max(14px,env(safe-area-inset-bottom))]">{children}</div>
    </div>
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
  problem,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  /** What needs attention, in red before the summary. */
  problem?: string;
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
            <span className="text-sm text-muted-foreground">
              {problem && <span className="font-bold text-problem">{problem} </span>}
              {summary}
            </span>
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
      <div className="h-24 bg-honey" />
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
