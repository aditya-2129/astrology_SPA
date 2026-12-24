import { handleAccount } from "@arthaveda/accounts";

export const POST = (request: Request) => handleAccount("POST account/recovery-code", request);
