import { AppHeader } from "@/components/app-header";
import { DocsNav } from "@/components/docs/docs-nav";
import { DOCS } from "@/lib/docs";

export default function DocsLayout({ children }: LayoutProps<"/docs">) {
  return (
    <>
      <AppHeader />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
        <DocsNav docs={DOCS.map(({ slug, title }) => ({ slug, title }))} />
        {children}
      </div>
    </>
  );
}
