import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Releases } from "@/components/admin/releases";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ReleasesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const access = await requireAdminPage("config.read", "/admin/releases");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  const view = (await searchParams).view === "history" ? "history" : "waiting";
  return <Releases key={view} view={view} />;
}
