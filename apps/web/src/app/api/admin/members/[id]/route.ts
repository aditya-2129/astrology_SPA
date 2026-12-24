import { handleAdmin } from "@arthaveda/admin";

export const PATCH = (request: Request) => handleAdmin("PATCH members/[id]", request);
export const DELETE = (request: Request) => handleAdmin("DELETE members/[id]", request);
