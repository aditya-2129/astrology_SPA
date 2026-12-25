import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST content/approve", request);
