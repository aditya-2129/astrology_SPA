import { handleCheckout } from "@arthaveda/checkout";

export const POST = (request: Request) => handleCheckout("POST orders/[ref]/cancel", request);
