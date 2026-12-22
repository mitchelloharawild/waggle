import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/docs/markdown";
import { DOCS, findDoc, loadDoc } from "@/lib/docs";

type Props = PageProps<"/docs/[slug]">;

export function generateStaticParams() {
  return DOCS.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const doc = findDoc((await params).slug);
  return doc ? { title: doc.title, description: doc.description } : {};
}

export default async function DocPage({ params }: Props) {
  const doc = findDoc((await params).slug);
  if (!doc) notFound();
  const markdown = await loadDoc(doc);
  return (
    <article className="flex flex-col gap-8">
      <Markdown>{markdown}</Markdown>
    </article>
  );
}
