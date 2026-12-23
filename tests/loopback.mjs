import { Socket } from "node:net";

// Preloaded into Next and its Node children. Leave IPC and local dev sockets available.
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const [options, host] = Array.isArray(args[0]) ? args[0] : args;
  if (typeof options === "number" || (typeof options === "object" && options?.port != null)) {
    const target = typeof options === "number" ? host : (options.host ?? options.hostname);
    if (
      typeof target === "string" &&
      !["localhost", "127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(target)
    ) {
      throw new Error("External TCP disabled in Next tests");
    }
  }
  return connect.apply(this, args);
};

// Next probes npm for update metadata. Simulate an offline registry so
// the framework can handle this optional check without opening a socket.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "registry.npmjs.org") throw new Error("Registry offline");
  return originalFetch(input, init);
};
