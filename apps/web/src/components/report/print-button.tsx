"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/admin/ui";

export function PrintButton({ children }: { children: string }) {
  // A press before the code has loaded would be lost.
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setReady(true), []);
  return (
    <Button disabled={!ready} onClick={() => window.print()}>
      <Printer size={18} aria-hidden />
      {children}
    </Button>
  );
}
