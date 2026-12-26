import { handleAdmin } from "@arthaveda/admin";

export const PATCH = (request: Request) => handleAdmin("PATCH products/[id]", request);
