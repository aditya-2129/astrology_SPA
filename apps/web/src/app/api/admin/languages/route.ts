import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET languages", request);
export const PUT = (request: Request) => handleAdmin("PUT languages", request);
