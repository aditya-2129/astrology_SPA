import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) => handleAdmin("POST products/[id]/versions", request);
