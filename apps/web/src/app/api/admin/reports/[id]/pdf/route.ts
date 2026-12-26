import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET reports/[id]/pdf", request);
export const POST = (request: Request) => handleAdmin("POST reports/[id]/pdf", request);
