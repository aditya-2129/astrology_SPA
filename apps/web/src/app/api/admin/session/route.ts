import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST session", request);
export const DELETE = (request: Request) => handleAdmin("DELETE session", request);
