import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Account } from "@/components/admin/account";
import { requireAdminPage } from "@/lib/admin-server";

export default async function AccountPage() {
  const access = await requireAdminPage("account.self", "/admin/account");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <Account />;
}
