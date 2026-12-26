import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { ProductScreen } from "@/components/admin/products";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const known = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id);
  const access = await requireAdminPage(
    "catalogue.manage",
    known ? `/admin/products/${id}` : "/admin/products",
  );
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  if (!known) return <Blocked kind="not-found" />;
  return <ProductScreen id={id} />;
}
