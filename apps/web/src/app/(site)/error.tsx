"use client";

import { PlainPage } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { Button } from "@/components/ui/button";

/** Shows nothing about the cause. The server has its own notes. */
export default function PageError() {
  const { t } = useSite();
  return (
    <PlainPage title={t.frame.errorTitle} text={t.frame.errorBody}>
      <Button kind="main" className="self-start" onClick={() => location.reload()}>
        {t.frame.again}
      </Button>
    </PlainPage>
  );
}
