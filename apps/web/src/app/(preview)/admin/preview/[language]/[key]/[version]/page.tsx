import { pageTypeOf } from "@arthaveda/core";
import { PublicPage } from "@/components/public/page";
import { wide } from "@/components/public/frame";
import { requireAdminPage } from "@/lib/admin-server";
import { previewLanguage, previewOf, type PreviewParams } from "@/lib/preview";
import { TEXTS } from "@/text";

export default async function PreviewPage({ params }: { params: Promise<PreviewParams> }) {
  const asked = await params;
  const { key, version } = asked;
  const language = previewLanguage(asked.language);
  const known = pageTypeOf(key) !== null && /^\d{1,6}$/.test(version);
  const access = await requireAdminPage(
    "config.read",
    known ? `/admin/preview/${language}/${key}/${version}` : "/admin/pages",
  );
  const preview = access.status === "ok" ? await previewOf(asked) : null;
  if (!preview) {
    return (
      <div lang="en" className={`${wide} flex flex-col gap-3 py-8`}>
        <h1 className="type-title">This can&apos;t be shown</h1>
        <p>The version does not exist, or your role does not allow it.</p>
      </div>
    );
  }
  return <PublicPage view={preview.view} texts={TEXTS[language]} start={preview.frame.start} />;
}
