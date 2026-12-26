import type { Metadata } from "next";
import { Frame } from "@/components/site/frame";
import { pageTexts } from "@/text";

export const metadata: Metadata = { title: "ArthaVeda" };

/** Phase 14 builds the start page. Until then it only says where someone is. */
export default async function StartPage() {
  const { texts } = await pageTexts();
  return (
    <Frame>
      <h1 lang="en" className="type-title">
        ArthaVeda
      </h1>
      <p className="text-muted-foreground">{texts.frame.made}</p>
    </Frame>
  );
}
