import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST enrolment/confirm", request);
