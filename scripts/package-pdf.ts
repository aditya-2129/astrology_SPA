/**
 * The folder `pdf` beside the report engine: the program that makes the pages, its template and
 * fonts, and the two libraries it starts. Only this Function gets it.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { builtinModules } from "node:module";
import { basename, dirname, join, relative, resolve } from "node:path";
import { rolldown } from "rolldown";

const ROOT = resolve(import.meta.dirname, "..");
const MODULES = join(ROOT, "node_modules");
const COMPILER = "@myriaddreamin/typst-ts-node-compiler";
const READER = "@hyzyla/pdfium";
const NODE_BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

/** The Linux of Appwrite's Node images. */
export const APPWRITE_NATIVE = "linux-x64-musl";
/** Unpacked. The library for the pages alone is 52 MB. */
export const MAX_PDF_FOLDER_BYTES = 70 * 1024 * 1024;

/** The library of this computer, which npm installed. The tests run the package with it. */
export function ownNative(): string {
  const start = `${basename(COMPILER)}-`;
  const [name] = readdirSync(join(MODULES, dirname(COMPILER))).filter((n) => n.startsWith(start));
  if (!name) throw new Error("The library for the pages is not installed");
  return name.slice(start.length);
}

interface Locked {
  readonly version: string;
  readonly resolved: string;
  readonly integrity: string;
}

/**
 * The library for another computer than this one. npm installs only our own, so it is taken from
 * the address in our lock file, and used only when it has the checksum that stands there.
 */
async function nativeFolder(native: string): Promise<string> {
  const name = `${COMPILER}-${native}`;
  const installed = join(MODULES, name);
  if (existsSync(installed)) return installed;
  const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as {
    packages: Record<string, Locked | undefined>;
  };
  const locked = lock.packages[`node_modules/${name}`];
  if (!locked?.integrity.startsWith("sha512-")) throw new Error(`"${name}" is not locked`);
  if (!locked.resolved.startsWith("https://registry.npmjs.org/")) {
    throw new Error(`"${name}" comes from an unknown address`);
  }
  const cache = join(ROOT, "dist/cache");
  const archive = join(cache, `${basename(name)}-${locked.version}.tgz`);
  const isRight = (bytes: Buffer) =>
    `sha512-${createHash("sha512").update(bytes).digest("base64")}` === locked.integrity;
  mkdirSync(cache, { recursive: true });
  if (!existsSync(archive) || !isRight(readFileSync(archive))) {
    const answer = await fetch(locked.resolved, { redirect: "error" });
    const bytes = Buffer.from(await answer.arrayBuffer());
    if (!answer.ok || !isRight(bytes)) throw new Error(`"${name}" has a wrong checksum`);
    writeFileSync(`${archive}.part`, bytes);
    renameSync(`${archive}.part`, archive);
  }
  const folder = mkdtempSync(join(cache, "native-"));
  // Without a drive letter, which some versions of tar take for the name of a computer.
  execFileSync("tar", ["-xzf", `../${basename(archive)}`], { cwd: folder, stdio: "ignore" });
  return join(folder, "package");
}

async function bundleProgram(): Promise<string> {
  const modules = new Set<string>();
  const build = await rolldown({
    input: join(ROOT, "packages/pdf/src/program.ts"),
    platform: "node",
    external: (id) => NODE_BUILTINS.has(id) || id === COMPILER || id === READER,
    plugins: [
      {
        name: "arthaveda-pdf-guard",
        moduleParsed({ id }) {
          if (!id.startsWith("\0")) modules.add(relative(ROOT, id).replaceAll("\\", "/"));
        },
      },
    ],
  });
  const { output } = await build.generate({ format: "esm", codeSplitting: false });
  await build.close();
  // The program that gets a report has nothing in it that knows a database or a key.
  const foreign = [...modules].filter((id) => !/^packages\/(pdf|core)\/src\//.test(id));
  if (foreign.length > 0) throw new Error(`Forbidden module "${foreign[0]}" in the PDF program`);
  const [chunk] = output;
  if (output.length !== 1 || chunk.type !== "chunk") throw new Error("Missing PDF program");
  return chunk.code;
}

/** Fills `<outDir>/pdf` and returns the paths, seen from `outDir`. */
export async function packagePdf(outDir: string, native: string): Promise<string[]> {
  const paths: string[] = [];
  const place = (path: string) => {
    const full = `pdf/${path}`;
    mkdirSync(dirname(join(outDir, full)), { recursive: true });
    paths.push(full);
    return join(outDir, full);
  };
  const copy = (from: string, to: string) => copyFileSync(from, place(to));

  writeFileSync(place("program.mjs"), await bundleProgram(), "utf8");
  writeFileSync(place("package.json"), '{ "private": true, "type": "module" }\n', "utf8");

  const assets = join(ROOT, "packages/pdf/assets");
  for (const file of readdirSync(assets).filter((name) => name.endsWith(".typ"))) {
    copy(join(assets, file), file);
  }
  for (const file of readdirSync(join(assets, "fonts"))) {
    copy(join(assets, "fonts", file), `fonts/${file}`);
  }

  // Only what is started, and each licence.
  const library = (from: string, name: string, files: readonly string[]) => {
    for (const file of files) copy(join(from, file), `node_modules/${name}/${file}`);
  };
  library(join(MODULES, COMPILER), COMPILER, [
    ...["package.json", "index.js", "index-napi.js", "LICENSE"],
  ]);
  library(join(MODULES, READER), READER, [
    ...["package.json", "LICENSE.md", "THIRD_PARTY_NOTICES.md"],
    ...["dist/index.esm.js", "dist/pdfium.wasm"],
  ]);
  const folder = await nativeFolder(native);
  try {
    const { main } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
      main: string;
    };
    if (!/^[a-z0-9.-]+\.node$/.test(main)) throw new Error("Unknown library for the pages");
    library(folder, `${COMPILER}-${native}`, ["package.json", main]);
  } finally {
    if (!folder.startsWith(MODULES)) rmSync(dirname(folder), { recursive: true, force: true });
  }
  return paths;
}
