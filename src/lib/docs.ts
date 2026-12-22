import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { withAppName } from "@/lib/app-name";

/**
 * The markdown files in docs/ that are published at /docs/{slug}. The files
 * stay the source of truth (they also render on GitHub); links between them
 * (`API.md#x`) are rewritten to site URLs by `docHref`.
 */
export const DOCS = [
  {
    slug: "privacy",
    file: "PRIVACY.md",
    title: "Privacy",
    description: "What is stored, who can see it, and how to delete it.",
  },
  {
    slug: "deployment",
    file: "DEPLOYMENT.md",
    title: "Deployment",
    description: "Self-host with Docker (Postgres or SQLite) or deploy to Vercel: environment variables, HTTPS, VAPID keys and rate limiting.",
  },
  {
    slug: "api",
    file: "API.md",
    title: "API and webhooks",
    description: "The REST API and signed webhooks.",
  },
  {
    slug: "architecture",
    file: "ARCHITECTURE.md",
    title: "Architecture",
    description: "Data model, offline use, scheduling and the contracts between areas.",
  },
  {
    slug: "development",
    file: "DEVELOPMENT.md",
    title: "Development",
    description: "Code layout, conventions and the Next.js 16 and Prisma 7 gotchas for contributors.",
  },
] as const;

export type Doc = (typeof DOCS)[number];

export function findDoc(slug: string): Doc | undefined {
  return DOCS.find((d) => d.slug === slug);
}

/** The doc's markdown, read at build time (every doc page is prerendered). */
export async function loadDoc(doc: Doc): Promise<string> {
  "use cache";
  return withAppName(await readFile(path.join(process.cwd(), "docs", doc.file), "utf8"));
}

/**
 * Where a link inside a doc should point on the site: other published docs
 * map to /docs/{slug}, and anything else is left alone.
 */
export function docHref(href: string): string {
  if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(href)) return href;
  const [target, hash] = href.split("#", 2);
  const anchor = hash ? `#${hash}` : "";
  const doc = DOCS.find((d) => d.file === path.posix.basename(target));
  if (doc) return `/docs/${doc.slug}${anchor}`;
  return `${target}${anchor}`;
}
