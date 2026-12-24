import { Blocked } from "@/components/admin/frame";
import { RecoveryCodes } from "@/components/admin/recovery-codes";
import { requireAdminPage } from "@/lib/admin-server";

export default async function RecoveryCodesPage() {
  const access = await requireAdminPage("account.self", "/admin/recovery-codes");
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <RecoveryCodes />;
}
