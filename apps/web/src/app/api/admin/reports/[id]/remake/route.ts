import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST reports/[id]/remake", request);
