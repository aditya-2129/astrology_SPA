"use client";

import { PlainPage } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { buttonClass } from "@/components/ui/button-class";

export default function NotFound() {
  const { t } = useSite();
  return (
    <PlainPage title={t.frame.missingTitle} text={t.frame.missingBody}>
      <a href="/" className={`${buttonClass("main")} self-start`}>
        {t.frame.toHome}
      </a>
    </PlainPage>
  );
}
