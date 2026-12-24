import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Flags } from "@/components/admin/flags";
import { requireAdminPage } from "@/lib/admin-server";

export default async function FlagsPage() {
  const access = await requireAdminPage("config.read", "/admin/flags");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <Flags />;
}
