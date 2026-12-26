import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET pages", request);
export const POST = (request: Request) => handleAdmin("POST pages", request);
