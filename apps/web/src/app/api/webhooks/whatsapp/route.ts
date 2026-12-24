import { handleWhatsApp } from "@arthaveda/accounts";

export const GET = (request: Request) => handleWhatsApp(request);
export const POST = (request: Request) => handleWhatsApp(request);
