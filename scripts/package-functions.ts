import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { rolldown } from "rolldown";
import { APPWRITE_NATIVE, MAX_PDF_FOLDER_BYTES, packagePdf } from "./package-pdf.ts";

const ROOT = resolve(import.meta.dirname, "..");
const MAX_BUNDLE_BYTES = 5 * 1024 * 1024;
const NODE_BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

export interface FunctionPackageSpec {
  readonly name: "report-engine" | "delivery-engine";
  readonly entry: string;
  readonly otherEngine: "report-engine" | "delivery-engine";
  /** Only one of them makes PDFs. */
  readonly withPdf: boolean;
}

export const FUNCTION_TARGETS: readonly FunctionPackageSpec[] = [
  {
    name: "report-engine",
    entry: "functions/report-engine/src/index.ts",
    otherEngine: "delivery-engine",
    withPdf: true,
  },
  {
    name: "delivery-engine",
    entry: "functions/delivery-engine/src/index.ts",
    otherEngine: "report-engine",
    withPdf: false,
  },
];

export interface PackageManifest {
  readonly name: string;
  readonly totalBytes: number;
  readonly externalImports: readonly string[];
  readonly sourceInputs: readonly string[];
  readonly files: readonly {
    readonly path: string;
    readonly bytes: number;
    readonly sha256: string;
  }[];
}

function sha256Hex(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}

function normalizePosix(p: string): string {
  return p.replaceAll("\\", "/");
}

export async function packageFunction(
  spec: FunctionPackageSpec,
  outRoot: string = join(ROOT, "dist/functions"),
  native: string = APPWRITE_NATIVE,
): Promise<PackageManifest> {
  const outDir = join(outRoot, spec.name);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const entryPath = join(ROOT, spec.entry);
  const externalImports = new Set<string>();
  const resolvedModules = new Set<string>();

  const build = await rolldown({
    input: entryPath,
    platform: "node",
    external(id) {
      if (NODE_BUILTINS.has(id)) {
        externalImports.add(id);
        return true;
      }
      return false;
    },
    plugins: [
      {
        name: "arthaveda-boundary-guard",
        moduleParsed(info) {
          if (!info.id.startsWith("\0")) {
            resolvedModules.add(normalizePosix(relative(ROOT, info.id)));
          }
        },
      },
    ],
  });

  const { output } = await build.generate({
    format: "esm",
    file: "index.mjs",
    minify: false,
    sourcemap: false,
    codeSplitting: false,
  });
  await build.close();

  const chunk = output.find((o) => o.type === "chunk" && o.fileName === "index.mjs");
  if (!chunk || chunk.type !== "chunk") {
    throw new Error(`Missing index.mjs output for ${spec.name}`);
  }

  for (const mod of resolvedModules) {
    if (
      mod.startsWith("apps/web/") ||
      mod.startsWith("infrastructure/") ||
      mod.startsWith("packages/writing/") ||
      mod.startsWith(`functions/${spec.otherEngine}/`) ||
      /typst|pdfium/i.test(mod) ||
      (!spec.withPdf && mod.startsWith("packages/pdf/")) ||
      /\.(node|ttf|otf|woff|woff2)$/i.test(mod)
    ) {
      throw new Error(`Forbidden module "${mod}" bundled into ${spec.name}`);
    }
  }

  for (const imp of chunk.imports) {
    if (!NODE_BUILTINS.has(imp)) {
      throw new Error(`Unexpected external import "${imp}" in ${spec.name}`);
    }
    externalImports.add(imp);
  }

  // The connection that costs money belongs to the operator's live test only.
  if (/json\.astrologyapi\.com|x-astrologyapi-key/i.test(chunk.code)) {
    throw new Error(`Live AstrologyAPI connection bundled into ${spec.name}`);
  }

  // Nothing of an order goes to an AI provider, so no Function knows one.
  if (
    /generativelanguage\.googleapis|api\.groq\.com|arthaveda-simulated-writing/i.test(chunk.code)
  ) {
    throw new Error(`AI writing bundled into ${spec.name}`);
  }

  const secretMarker = process.env.ARTHAVEDA_TEST_SECRET;
  if (secretMarker && chunk.code.includes(secretMarker)) {
    throw new Error(`Secret marker leaked into ${spec.name} bundle`);
  }

  const pkgJson = `${JSON.stringify(
    {
      name: `@arthaveda/${spec.name}`,
      private: true,
      type: "module",
      main: "./index.mjs",
    },
    null,
    2,
  )}\n`;

  writeFileSync(join(outDir, "index.mjs"), chunk.code, "utf8");
  writeFileSync(join(outDir, "package.json"), pkgJson, "utf8");

  const pdfNames = spec.withPdf ? await packagePdf(outDir, native) : [];
  const fileNames = ["index.mjs", "package.json", ...pdfNames].sort();
  const files = fileNames.map((name) => {
    const buf = readFileSync(join(outDir, name));
    return { path: name, bytes: buf.byteLength, sha256: sha256Hex(buf) };
  });
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const pdfBytes = files
    .filter(({ path }) => path.startsWith("pdf/"))
    .reduce((sum, f) => sum + f.bytes, 0);
  if (totalBytes - pdfBytes > MAX_BUNDLE_BYTES) {
    throw new Error(`Bundle ${spec.name} (${totalBytes} bytes) exceeds 5 MB limit`);
  }
  if (pdfBytes > MAX_PDF_FOLDER_BYTES) {
    throw new Error(`The PDF folder of ${spec.name} (${pdfBytes} bytes) exceeds 70 MB limit`);
  }

  const manifest: PackageManifest = {
    name: spec.name,
    totalBytes,
    externalImports: [...externalImports].sort(),
    sourceInputs: [...resolvedModules].sort(),
    files,
  };
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return manifest;
}

export async function packageAllFunctions(
  outRoot: string = join(ROOT, "dist/functions"),
  native: string = APPWRITE_NATIVE,
) {
  const manifests: PackageManifest[] = [];
  for (const spec of FUNCTION_TARGETS) {
    manifests.push(await packageFunction(spec, outRoot, native));
  }
  return manifests;
}

const isDirectRun =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  const manifests = await packageAllFunctions();
  console.log(
    JSON.stringify(
      manifests.map((m) => ({
        name: m.name,
        totalBytes: m.totalBytes,
        externalImports: m.externalImports,
        files: m.files,
      })),
      null,
      2,
    ),
  );
}
