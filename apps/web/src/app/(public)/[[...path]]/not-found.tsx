"use client";

import { usePathname } from "next/navigation";
import { buttonClass } from "@/components/ui/button-class";
import { MISSING } from "@/text/last-resort";

export default function NotFound() {
  const isHindi = /^\/hi(\/|$)/.test(usePathname() ?? "");
  const { title, text, home } = MISSING[isHindi ? "hi" : "en"];
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-start gap-6 px-5 pt-8 pb-16">
      <title>{`${title} | ArthaVeda`}</title>
      <h1 className="type-title">{title}</h1>
      <p>{text}</p>
      <a href={isHindi ? "/hi" : "/"} className={buttonClass("main")}>
        {home}
      </a>
    </div>
  );
}
