import { NOTICE_FIELDS, PAGE_FIELDS, REPORT_FIELDS, SECTIONS, pageTypeOf } from "@arthaveda/core";
import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { SitePageEditor } from "@/components/admin/site-page-editor";
import { requireAdminPage } from "@/lib/admin-server";

const FORMS = {
  page: PAGE_FIELDS,
  report: REPORT_FIELDS,
  notice: NOTICE_FIELDS,
  sections: SECTIONS,
} as const;

export default async function SitePagePage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ version?: string | string[] }>;
}) {
  const { key } = await params;
  const known = pageTypeOf(key) !== null && key.length <= 36;
  const access = await requireAdminPage(
    "config.read",
    known ? `/admin/pages/${key}` : "/admin/pages",
  );
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  if (!known) return <Blocked kind="not-found" />;
  const { version } = await searchParams;
  const asked = typeof version === "string" && /^\d{1,6}$/.test(version) ? version : null;
  return (
    <SitePageEditor key={`${key}|${asked ?? ""}`} pageKey={key} version={asked} forms={FORMS} />
  );
}
