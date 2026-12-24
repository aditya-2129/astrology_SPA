import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Providers } from "@/components/admin/providers";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ProvidersPage() {
  const access = await requireAdminPage("config.read", "/admin/providers");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <Providers />;
}
