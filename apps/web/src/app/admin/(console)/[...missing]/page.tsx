import { Blocked } from "@/components/admin/frame";
import { requireAdminPage } from "@/lib/admin-server";

export default async function MissingPage() {
  const access = await requireAdminPage("account.self");
  return <Blocked kind={access.status === "ok" ? "not-found" : "unavailable"} />;
}
