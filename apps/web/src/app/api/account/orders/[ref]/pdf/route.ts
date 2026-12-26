import { handleAccount } from "@arthaveda/accounts";

export const GET = (request: Request) => handleAccount("GET account/orders/[ref]/pdf", request);
