import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { SitePages } from "@/components/admin/site-pages";
import { requireAdminPage } from "@/lib/admin-server";

export default async function PagesPage() {
  const access = await requireAdminPage("config.read", "/admin/pages");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <SitePages />;
}
