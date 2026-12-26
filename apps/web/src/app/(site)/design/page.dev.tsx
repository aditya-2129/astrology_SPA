import type { Metadata } from "next";
import { PDF_WORDS } from "@arthaveda/core";
import { DesignParts } from "@/components/design/parts";

export const metadata: Metadata = { title: "Design | ArthaVeda" };

/** All parts of the website in every state. The built website does not have this page. */
export default function DesignPage() {
  return <DesignParts chartWords={PDF_WORDS} />;
}
