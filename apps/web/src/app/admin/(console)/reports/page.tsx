import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { ReportsScreen } from "@/components/admin/reports";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ReportsPage() {
  const access = await requireAdminPage("reviews.read", "/admin/reports");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <ReportsScreen />;
}
