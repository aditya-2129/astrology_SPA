import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST pages/[id]/approve", request);
