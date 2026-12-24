import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Languages } from "@/components/admin/languages";
import { requireAdminPage } from "@/lib/admin-server";

export default async function LanguagesPage() {
  const access = await requireAdminPage("config.read", "/admin/languages");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <Languages />;
}
