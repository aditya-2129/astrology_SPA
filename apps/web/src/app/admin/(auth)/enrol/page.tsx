import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authStep } from "@arthaveda/admin";
import { Enrol } from "@/components/admin/enrol";
import { Blocked } from "@/components/admin/frame";

export default async function EnrolPage() {
  const { step } = await authStep(await headers());
  if (step === "unavailable") return <Blocked kind="unavailable" />;
  if (step === "none") redirect("/admin/sign-in?reason=restart");
  if (step === "verify") redirect("/admin/verify");
  if (step === "complete") redirect("/admin");
  return <Enrol />;
}
