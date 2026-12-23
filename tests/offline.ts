import { Socket } from "node:net";
import { vi } from "vitest";

function deny(): never {
  throw new Error("Network disabled in tests");
}
vi.stubGlobal("fetch", async () => deny());
vi.spyOn(Socket.prototype, "connect").mockImplementation(deny);
