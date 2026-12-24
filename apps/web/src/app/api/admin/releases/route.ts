import { handleAdmin } from "@arthaveda/admin";

export const GET = (request: Request) => handleAdmin("GET releases", request);
