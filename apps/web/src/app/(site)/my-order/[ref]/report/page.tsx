import { headers } from "next/headers";
import { myReportPage } from "@arthaveda/checkout";
import { Stopped } from "@/components/checkout/stopped";
import { pdfProblem } from "@/lib/report-text";
import { ReportPage } from "@/components/report/report-page";
import { pageTitle } from "@/text";

export const generateMetadata = () => pageTitle("report");

export default async function MyReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<{ pdf?: string }>;
}) {
  const { ref } = await params;
  const result = await myReportPage(await headers(), ref);
  if (!result.ok) return <Stopped code={result.code} simulated={result.simulated} />;
  return (
    <ReportPage
      data={result.data}
      strip={result.simulated ? "orders" : null}
      pdfHref={`/api/orders/${ref}/pdf`}
      problem={pdfProblem((await searchParams).pdf)}
      back={{ to: "order", href: `/my-order/${ref}` }}
    />
  );
}
