import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST members/[id]/sign-out", request);
