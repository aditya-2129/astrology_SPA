import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { OverviewScreen } from "@/components/admin/overview";
import { requireAdminPage } from "@/lib/admin-server";

export default async function OverviewPage() {
  const access = await requireAdminPage("overview.read");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <OverviewScreen />;
}
