/**
 * Plays WhatsApp for the local simulator: sends a signed, Meta-shaped message to the server on
 * this computer. Nothing can reach WhatsApp, and it works only with made-up settings.
 *
 * node scripts/whatsapp-sim.ts --from 9000000001 --text "AV7K-2M9P-XQ4T"
 *   [--port 3000] [--forwarded] [--no-number] [--minutes-ago 5]
 */
import { parseArgs } from "node:util";
import { messageCall, signBody, simulatedAccounts } from "@arthaveda/accounts/simulated-whatsapp";
import { LOCAL_SIM_SEED } from "./admin-sim-seed.ts";

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    text: { type: "string" },
    port: { type: "string", default: "3000" },
    forwarded: { type: "boolean", default: false },
    "no-number": { type: "boolean", default: false },
    "minutes-ago": { type: "string", default: "0" },
  },
});
const number = values.from ?? "";
if (!/^[6-9]\d{9}$/.test(number) || !values.text || !/^\d{2,5}$/.test(values.port)) {
  throw new Error('Use: --from 9000000001 --text "the code shown on the page"');
}
const { whatsapp } = simulatedAccounts(process.env.ARTHAVEDA_ADMIN_SIM_SEED || LOCAL_SIM_SEED);
const body = JSON.stringify(
  messageCall(whatsapp, [
    {
      text: values.text,
      from: values["no-number"] ? null : `91${number}`,
      at: Date.now() - Number(values["minutes-ago"]) * 60_000,
      ...(values.forwarded ? { forwarded: "forwarded" as const } : {}),
    },
  ]),
);
// Fixed on purpose: there is no way to point it anywhere else.
const response = await fetch(`http://127.0.0.1:${values.port}/api/webhooks/whatsapp`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-hub-signature-256": signBody(whatsapp.appSecret, body),
  },
  body,
});
console.log(
  response.ok
    ? "Delivered. The page shows what became of it."
    : `Refused with ${response.status}. Is the local simulator running on this port?`,
);
