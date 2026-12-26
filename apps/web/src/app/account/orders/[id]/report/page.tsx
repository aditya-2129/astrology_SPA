import type { Metadata } from "next";
import { headers } from "next/headers";
import { accountReportPage } from "@arthaveda/accounts";
import { AccountStopped } from "@/components/account/parts";
import { pdfProblem } from "@/lib/report-text";
import { ReportPage } from "@/components/report/report-page";

export const metadata: Metadata = { title: "Your report | ArthaVeda" };

export default async function AccountReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pdf?: string }>;
}) {
  const { id } = await params;
  const result = await accountReportPage(await headers(), id);
  if (!result.ok) {
    return <AccountStopped problem={{ code: result.code }} simulated={result.simulated} />;
  }
  return (
    <ReportPage
      data={result.data}
      simulated={result.simulated}
      strip="Simulated sign-in. Made-up numbers only."
      pdfHref={`/api/account/orders/${id}/pdf`}
      problem={pdfProblem((await searchParams).pdf)}
      back={{ to: "account", href: "/account" }}
    />
  );
}
