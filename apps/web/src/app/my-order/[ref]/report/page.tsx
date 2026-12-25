import type { Metadata } from "next";
import { headers } from "next/headers";
import { myReportPage } from "@arthaveda/checkout";
import { Stopped } from "@/components/checkout/frame";
import { ReportPage } from "@/components/report/report-page";

export const metadata: Metadata = { title: "Your report | ArthaVeda" };

export default async function MyReportPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const result = await myReportPage(await headers(), ref);
  if (!result.ok) return <Stopped code={result.code} simulated={result.simulated} />;
  return (
    <ReportPage
      data={result.data}
      simulated={result.simulated}
      back={{ to: "order", href: `/my-order/${ref}` }}
    />
  );
}
