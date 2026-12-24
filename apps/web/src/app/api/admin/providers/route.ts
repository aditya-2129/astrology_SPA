import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET providers", request);
export const PUT = (request: Request) => handleAdmin("PUT providers", request);
