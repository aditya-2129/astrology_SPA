import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { SettingsList } from "@/components/admin/settings-list";
import { requireAdminPage } from "@/lib/admin-server";

export default async function SettingsPage() {
  const access = await requireAdminPage("config.read", "/admin/settings");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <SettingsList />;
}
