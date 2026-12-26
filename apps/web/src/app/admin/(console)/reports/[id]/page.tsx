import { notFound } from "next/navigation";
import { Denied } from "@/components/admin/console";
import { Blocked } from "@/components/admin/frame";
import { ReportScreen } from "@/components/admin/reports";
import { requireAdminPage } from "@/lib/admin-server";

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string; pdf?: string }>;
}) {
  const { id } = await params;
  if (!/^[A-Za-z0-9._-]{1,36}$/.test(id) || id.startsWith(".")) notFound();
  const access = await requireAdminPage("reviews.read", `/admin/reports/${id}`);
  if (access.status === "denied") return <Denied />;
  if (access.status !== "ok") return <Blocked kind="unavailable" />;
  const { version, pdf } = await searchParams;
  const wanted = /^[1-9]\d?$/.test(version ?? "") ? version! : null;
  return (
    <ReportScreen
      key={`${id}-${wanted ?? ""}`}
      id={id}
      version={wanted}
      pdfFailed={pdf !== undefined}
    />
  );
}
