import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET products", request);
export const POST = (request: Request) => handleAdmin("POST products", request);
