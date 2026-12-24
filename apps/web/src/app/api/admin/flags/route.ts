import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET flags", request);
export const PUT = (request: Request) => handleAdmin("PUT flags", request);
