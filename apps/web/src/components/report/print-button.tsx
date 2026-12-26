"use client";

import { Printer } from "lucide-react";
import { useReady } from "@/components/site/frame";
import { Button } from "@/components/ui/button";

export function PrintButton({ children }: { children: string }) {
  const ready = useReady();
  return (
    <Button disabled={!ready} onClick={() => window.print()}>
      <Printer size={18} aria-hidden />
      {children}
    </Button>
  );
}
