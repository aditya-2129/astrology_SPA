import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { SettingEditor } from "@/components/admin/setting-editor";
import { requireAdminPage } from "@/lib/admin-server";

export default async function SettingPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ scope?: string; id?: string }>;
}) {
  const { key } = await params;
  const known = /^[A-Za-z.]{1,40}$/.test(key);
  const access = await requireAdminPage(
    "config.read",
    known ? `/admin/settings/${key}` : "/admin/settings",
  );
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  const { scope, id } = await searchParams;
  const narrow =
    (scope === "product" || scope === "product_version") &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id ?? "");
  return (
    <SettingEditor
      key={`${key}|${scope}|${id}`}
      settingKey={key}
      scope={narrow ? scope : "global"}
      scopeId={narrow ? id! : "*"}
    />
  );
}
