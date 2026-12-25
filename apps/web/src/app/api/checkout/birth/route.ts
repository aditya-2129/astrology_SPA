import { handleCheckout } from "@arthaveda/checkout";

export const POST = (request: Request) => handleCheckout("POST checkout/birth", request);
