"use client";

/** Shows nothing about the cause. The server has its own notes. */
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LAST_RESORT } from "@/text/last-resort";

export default function PageError() {
  const isHindi = /^\/hi(\/|$)/.test(usePathname() ?? "");
  const { title, text, again } = LAST_RESORT[isHindi ? 1 : 0];
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-start gap-6 px-5 pt-8 pb-16">
      <title>{`${title} | ArthaVeda`}</title>
      <h1 className="type-title">{title}</h1>
      <p>{text}</p>
      <Button kind="main" onClick={() => location.reload()}>
        {again}
      </Button>
    </div>
  );
}
