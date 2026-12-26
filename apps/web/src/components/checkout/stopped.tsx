"use client";

import type { CheckoutErrorCode } from "@arthaveda/checkout/contract";
import { PlainPage } from "@/components/site/frame";
import { useSite } from "@/components/site/texts";
import { buttonClass } from "@/components/ui/button-class";
import { orderProblem } from "@/lib/page-text";

export function Stopped({ code, simulated }: { code: CheckoutErrorCode; simulated: boolean }) {
  const { t } = useSite();
  const [title, text] = orderProblem(t, { code }, "none");
  return (
    <PlainPage title={title} text={text} strip={simulated ? "orders" : null}>
      <a href="/" className={`${buttonClass("secondary")} self-start`}>
        {t.frame.toHome}
      </a>
    </PlainPage>
  );
}
