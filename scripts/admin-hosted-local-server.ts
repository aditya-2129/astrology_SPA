/** The parts of admin-hosted-local.ts, kept apart so tests can run them. Not product code. */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import { request as secureRequest } from "node:https";
import { createServer as createTcpServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";

const LOOPBACK = "127.0.0.1";
/** Reserved: it can never be a real address. The app accepts only an https origin. */
export const INNER_ORIGIN = "https://admin.arthaveda.invalid";
export const STOP_AFTER_MS = 60 * 60 * 1000;
const TEAM_PATH = "/teams/arthaveda-admins/memberships";
/** A narrow key is refused all of these. */
const TOO_WIDE = ["/users", "/functions", "/storage/buckets"];

/** Shown to the operator as it is. Never holds a value that was typed. */
export class Refusal extends Error {}

export interface HostedTarget {
  readonly endpoint: string;
  readonly projectId: string;
}

/** Nothing starts unless it is asked for in full. Refused words are not repeated. */
export function readTarget(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): HostedTarget {
  if (argv.length !== 3 || argv[0] !== "--hosted" || argv[1] !== "--project" || !argv[2]) {
    throw new Refusal(
      "Use exactly: node scripts/admin-hosted-local.ts --hosted --project <project id>. The key is asked for afterwards and is never part of the command.",
    );
  }
  const endpoint = env.ARTHAVEDA_INFRA_ENDPOINT ?? "";
  const projectId = env.ARTHAVEDA_INFRA_PROJECT_ID ?? "";
  if (!projectId || argv[2] !== projectId) {
    throw new Refusal("--project must match ARTHAVEDA_INFRA_PROJECT_ID.");
  }
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  const known =
    url?.protocol === "https:" &&
    /^([a-z0-9-]+\.)?cloud\.appwrite\.io$/.test(url.hostname) &&
    !url.port &&
    endpoint === `${url.origin}/v1`;
  if (!known) throw new Refusal("ARTHAVEDA_INFRA_ENDPOINT must be an Appwrite Cloud address.");
  return { endpoint, projectId };
}

export function checkTypedKey(key: string, operatorKey: string | undefined): string {
  if (!/^[\x21-\x7e]{20,4096}$/.test(key)) throw new Refusal("That is not an API key.");
  if (operatorKey && key === operatorKey) {
    throw new Refusal("This is the operator key. Use the separate, narrow, short-lived key.");
  }
  return key;
}

function statusOf(target: HostedTarget, path: string, key: string, ca?: string): Promise<number> {
  return new Promise((done, fail) => {
    const call = secureRequest(
      `${target.endpoint}${path}`,
      {
        headers: { "x-appwrite-project": target.projectId, "x-appwrite-key": key },
        timeout: 15_000,
        ...(ca ? { ca } : {}),
      },
      (answer) => {
        // The body may hold personal details. It is never read.
        answer.destroy();
        done(answer.statusCode ?? 0);
      },
    );
    call.on("timeout", () => call.destroy(new Error("timeout")));
    call.on("error", () => fail(new Refusal("Appwrite could not be reached to check the key.")));
    call.end();
  });
}

/** Read-only. Refuses a key that can do more than the admin app needs, or that does not work. */
export async function checkKeyScope(target: HostedTarget, key: string, ca?: string): Promise<void> {
  for (const path of TOO_WIDE) {
    const status = await statusOf(target, path, key, ca);
    if (status !== 401 && status !== 403) {
      throw new Refusal(
        "This key can do more than it should, or that could not be checked. It needs only sessions.write, teams.read, rows.read and rows.write.",
      );
    }
  }
  if ((await statusOf(target, TEAM_PATH, key, ca)) !== 200) {
    throw new Refusal("The key was not accepted, or it lacks teams.read.");
  }
}

const isAdminPath = (url: string) => /^\/(api\/)?admin([/?]|$)/.test(url);
/** Set by Appwrite or a proxy on a real site. A caller's own are always removed. */
const SETTABLE_BY_PLATFORM = /^(x-appwrite-|x-forwarded-|forwarded$|x-real-ip$)/;
const HOP_BY_HOP = /^(connection|keep-alive|proxy-.*|te|trailer|upgrade)$/;

export function innerHeaders(
  headers: IncomingHttpHeaders,
  url: string,
  outerOrigin: string,
  key: string,
): IncomingHttpHeaders {
  const out: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!SETTABLE_BY_PLATFORM.test(name) && !HOP_BY_HOP.test(name)) out[name] = value;
  }
  // Only our own exact address is translated. Any other origin reaches the app and is refused.
  if (headers.origin === outerOrigin) out.origin = INNER_ORIGIN;
  else if (headers.origin === INNER_ORIGIN) delete out.origin;
  if (isAdminPath(url)) {
    out["x-appwrite-key"] = key;
    out["x-appwrite-client-ip"] = LOOPBACK;
  }
  return out;
}

const listen = (server: Server, port: number) =>
  new Promise<number>((done, fail) => {
    server.once("error", fail);
    server.listen(port, LOOPBACK, () => done((server.address() as AddressInfo).port));
  });

/** The only door: this computer, this exact address, no upgrades. */
export async function startFront(options: {
  readonly innerPort: number;
  readonly key: string;
  readonly port?: number;
}): Promise<{ origin: string; server: Server }> {
  let origin = "";
  const server = createServer((incoming, outgoing) => {
    const refuse = (status: number) => {
      outgoing.writeHead(status, { "cache-control": "no-store" }).end();
      incoming.resume();
    };
    const url = incoming.url ?? "";
    if (`http://${incoming.headers.host}` !== origin || !url.startsWith("/")) return refuse(421);
    const inner = request(
      {
        host: LOOPBACK,
        port: options.innerPort,
        method: incoming.method,
        path: url,
        headers: innerHeaders(incoming.headers, url, origin, options.key),
      },
      (answer) => {
        const headers = Object.fromEntries(
          Object.entries(answer.headers).filter(([name]) => !HOP_BY_HOP.test(name)),
        );
        outgoing.writeHead(answer.statusCode ?? 502, headers);
        answer.pipe(outgoing);
      },
    );
    inner.on("error", () => (outgoing.headersSent ? outgoing.destroy() : refuse(502)));
    outgoing.on("close", () => inner.destroy());
    incoming.pipe(inner);
  });
  server.on("upgrade", (_request, socket) => socket.destroy());
  origin = `http://${LOOPBACK}:${await listen(server, options.port ?? 0)}`;
  return { origin, server };
}

async function freePort(): Promise<number> {
  const probe = createTcpServer();
  const port = await new Promise<number>((done, fail) => {
    probe.once("error", fail);
    probe.listen(0, LOOPBACK, () => done((probe.address() as AddressInfo).port));
  });
  await new Promise((done) => probe.close(done));
  return port;
}

/** Named one by one. The app never receives the operator's settings, nor the key. */
export function appEnvironment(
  target: HostedTarget,
  from: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME"]) {
    if (from[name]) out[name] = from[name];
  }
  return {
    ...out,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    ARTHAVEDA_MODE: "synthetic",
    ARTHAVEDA_ADMIN_IDENTITY: "appwrite",
    ARTHAVEDA_ADMIN_ORIGIN: INNER_ORIGIN,
    // New for each run, so no cookie outlives it.
    ARTHAVEDA_ADMIN_SECRET: randomBytes(48).toString("base64"),
    APPWRITE_SITE_API_ENDPOINT: target.endpoint,
    APPWRITE_SITE_PROJECT_ID: target.projectId,
  };
}

export interface LocalAdmin {
  readonly origin: string;
  readonly innerPort: number;
  /** Settles when everything has stopped, for whatever reason. */
  readonly stopped: Promise<void>;
  stop(): Promise<void>;
}

export async function startLocalAdmin(options: {
  /** The repository folder, holding a finished build. */
  readonly root: string;
  readonly target: HostedTarget;
  readonly key: string;
  readonly stopAfterMs?: number;
  /** For the automated test only: the certificate of its stand-in for Appwrite. */
  readonly test?: { readonly ca: string; readonly env: Readonly<Record<string, string>> };
}): Promise<LocalAdmin> {
  const { root, target, key, test } = options;
  if (!existsSync(resolve(root, "apps/web/.next/BUILD_ID"))) {
    throw new Refusal("Build the app first: npm.cmd run build");
  }
  await checkKeyScope(target, key, test?.ca);

  const innerPort = await freePort();
  const next = resolve(root, "node_modules/next/dist/bin/next");
  const app: ChildProcess = spawn(
    process.execPath,
    [next, "start", resolve(root, "apps/web"), "--hostname", LOOPBACK, "--port", String(innerPort)],
    { env: { ...appEnvironment(target, process.env), ...test?.env }, stdio: "inherit" },
  );
  const exited = new Promise<void>((done) => {
    app.once("exit", () => done());
    app.once("error", () => done());
  });
  let running = true;
  void exited.then(() => (running = false));
  for (let waited = 0; ; waited += 250) {
    if (!running) throw new Refusal("The app did not start.");
    if (await answers(innerPort)) break;
    if (waited >= 60_000) {
      app.kill();
      throw new Refusal("The app did not start in time.");
    }
    await new Promise((done) => setTimeout(done, 250));
  }

  const { origin, server } = await startFront({ innerPort, key });
  const closed = new Promise<void>((done) => server.once("close", () => done()));
  const stop = async () => {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
    app.kill();
    await Promise.all([closed, exited]);
  };
  const timer = setTimeout(() => void stop(), options.stopAfterMs ?? STOP_AFTER_MS);
  // Never leave the door open without the app behind it.
  void exited.then(stop);
  return { origin, innerPort, stop, stopped: Promise.all([closed, exited]).then(() => undefined) };
}

const answers = (port: number) =>
  new Promise<boolean>((done) => {
    const call = request({ host: LOOPBACK, port, path: "/", timeout: 5_000 }, (answer) => {
      answer.resume();
      done(true);
    });
    call.on("timeout", () => call.destroy());
    call.on("error", () => done(false));
    call.end();
  });
