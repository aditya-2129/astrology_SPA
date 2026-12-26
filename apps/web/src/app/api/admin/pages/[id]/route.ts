import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET pages/[id]", request);
export const PATCH = (request: Request) => handleAdmin("PATCH pages/[id]", request);
