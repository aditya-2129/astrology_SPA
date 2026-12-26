import { handleCheckout } from "@arthaveda/checkout";

export const GET = (request: Request) => handleCheckout("GET orders/[ref]/pdf", request);
