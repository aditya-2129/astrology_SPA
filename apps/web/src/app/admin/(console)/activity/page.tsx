import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { Activity } from "@/components/admin/activity";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; actor?: string }>;
}) {
  const access = await requireAdminPage("audit.read", "/admin/activity");
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  const { group, actor } = await searchParams;
  return (
    <Activity
      group={
        /^(signin|mfa|access|members|configuration|content|orders|accounts|reports)$/.test(
          group ?? "",
        )
          ? group!
          : ""
      }
      actor={/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(actor ?? "") ? actor! : ""}
    />
  );
}
