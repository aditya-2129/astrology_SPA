import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST settings/drafts", request);
