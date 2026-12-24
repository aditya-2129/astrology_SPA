import { handleAdmin } from "@arthaveda/admin";

export const PATCH = (request: Request) => handleAdmin("PATCH settings/drafts/[id]", request);
