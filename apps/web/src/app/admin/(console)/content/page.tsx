import { Denied } from "@/components/admin/console";
import { ContentScreen } from "@/components/admin/content";
import { Blocked } from "@/components/admin/frame";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ContentPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; chapter?: string }>;
}) {
  const access = await requireAdminPage("config.read", "/admin/content");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  const { view, chapter } = await searchParams;
  return (
    <ContentScreen
      view={view === "releases" ? "releases" : "read"}
      chapter={/^[a-z_]{1,40}$/.test(chapter ?? "") ? chapter! : null}
    />
  );
}
