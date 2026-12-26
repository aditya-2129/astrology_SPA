import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Products } from "@/components/admin/products";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ProductsPage() {
  const access = await requireAdminPage("catalogue.manage", "/admin/products");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  return <Products />;
}
