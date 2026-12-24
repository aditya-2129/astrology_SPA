import { handleAdmin } from "@arthaveda/admin";

export const POST = (request: Request) =>
  handleAdmin("POST settings/revisions/[id]/retire", request);
