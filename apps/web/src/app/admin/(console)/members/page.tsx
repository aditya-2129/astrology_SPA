import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Members } from "@/components/admin/members";
import { requireAdminPage } from "@/lib/admin-server";

export default async function MembersPage() {
  const access = await requireAdminPage("members.read", "/admin/members");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <Members />;
}
