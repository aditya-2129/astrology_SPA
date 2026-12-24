import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST session/others/sign-out", request);
