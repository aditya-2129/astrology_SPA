import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import * as astrology from "@arthaveda/astrology";
import * as writing from "@arthaveda/writing";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const NODE_BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

const CONTRACTS = new Set([
  "@arthaveda/admin/contract",
  "@arthaveda/checkout/contract",
  "@arthaveda/accounts/contract",
]);

function listTsFiles(dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter(
      (e) =>
        e.isFile() &&
        /\.[cm]?[jt]sx?$/.test(e.name) &&
        !e.parentPath.includes("node_modules") &&
        !e.parentPath.includes(".next") &&
        !e.parentPath.includes(`${join("dist")}`),
    )
    .map((e) => join(e.parentPath, e.name));
}

function normalizePosix(p: string): string {
  return p.replaceAll("\\", "/");
}

/** An import whose target is only known when it runs. No rule below could judge it. */
const UNREADABLE = "(not a fixed text)";

function collectSpecifiers(sourceFile: ts.SourceFile): string[] {
  const specs: string[] = [];
  function visit(node: ts.Node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specs.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [first] = node.arguments;
      specs.push(first && ts.isStringLiteralLike(first) ? first.text : UNREADABLE);
    } else if (ts.isIdentifier(node) && node.text === "createRequire") {
      specs.push(UNREADABLE);
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require"
    ) {
      specs.push(UNREADABLE);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      specs.push(node.moduleReference.expression.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return specs;
}

export function checkSourceBoundaries(relPath: string, content: string): string[] {
  const norm = normalizePosix(relPath);
  const errors: string[] = [];
  const kind = norm.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(norm, content, ts.ScriptTarget.ES2023, true, kind);

  const checkErasable =
    norm.startsWith("packages/") ||
    norm.startsWith("infrastructure/") ||
    norm.startsWith("functions/") ||
    norm.startsWith("scripts/");

  if (checkErasable) {
    function visitSyntax(node: ts.Node) {
      if (ts.isEnumDeclaration(node)) {
        errors.push(`${norm}: forbidden enum declaration "${node.name.text}"`);
      } else if (ts.isModuleDeclaration(node) && (node.flags & ts.NodeFlags.Namespace) !== 0) {
        errors.push(`${norm}: forbidden namespace declaration "${node.name.getText(sf)}"`);
      } else if (ts.isParameterPropertyDeclaration(node, node.parent)) {
        errors.push(`${norm}: forbidden parameter property "${node.name.getText(sf)}"`);
      }
      ts.forEachChild(node, visitSyntax);
    }
    visitSyntax(sf);
  }

  for (const spec of collectSpecifiers(sf)) {
    if (spec === UNREADABLE) {
      // Operators' scripts are started by hand, and are not part of the product.
      if (!norm.startsWith("scripts/")) errors.push(`${norm}: import of something not fixed`);
      continue;
    }
    // A full address could name any file and pass every rule below.
    if (/^(?!node:)[a-z][a-z0-9+.-]*:|^[\\/]/i.test(spec)) {
      errors.push(`${norm}: import by full address "${spec}"`);
    }
    if (norm.startsWith("apps/web/") && spec.startsWith("@/") && spec.includes("..")) {
      errors.push(`${norm}: "${spec}" leaves its folder`);
    }
    const isRelative = spec.startsWith("./") || spec.startsWith("../");
    const isNode = spec.startsWith("node:") || NODE_BUILTINS.has(spec);

    if (isRelative) {
      const target = normalizePosix(relative(ROOT, resolve(ROOT, norm, "..", spec)));
      const owner = (p: string) => {
        if (p.startsWith("packages/core/")) return "core";
        if (p.startsWith("packages/database/")) return "database";
        if (p.startsWith("packages/admin/")) return "admin";
        if (p.startsWith("packages/checkout/")) return "checkout";
        if (p.startsWith("packages/accounts/")) return "accounts";
        if (p.startsWith("packages/places/")) return "places";
        if (p.startsWith("packages/astrology/")) return "astrology";
        if (p.startsWith("packages/interpretation/")) return "interpretation";
        if (p.startsWith("packages/writing/")) return "writing";
        if (p.startsWith("packages/pdf/")) return "pdf";
        if (p.startsWith("infrastructure/appwrite/")) return "infrastructure";
        if (p.startsWith("functions/report-engine/")) return "report-engine";
        if (p.startsWith("functions/delivery-engine/")) return "delivery-engine";
        if (p.startsWith("apps/web/")) return "web";
        if (p.startsWith("scripts/")) return "scripts";
        return "other";
      };
      // Only its own public entry leads to it, and only operators may use that.
      const own = target.replace("packages/astrology/src/", "");
      if (target !== own && /^(senders\/live|testing)\b/.test(own)) {
        errors.push(`${norm}: forbidden import of "${own}" by the product`);
      }
      // The same for AI: its real connections lead nowhere but to their own entry.
      const writing = target.replace("packages/writing/src/", "");
      if (
        target !== writing &&
        /^senders\/(?:live|gemini|groq)\b/.test(writing) &&
        norm !== "packages/writing/src/senders/live.ts"
      ) {
        errors.push(`${norm}: forbidden import of "${writing}"`);
      }
      if (owner(norm) !== owner(target) && owner(target) !== "other") {
        errors.push(`${norm}: forbidden cross-workspace relative import "${spec}" -> ${target}`);
      }
      continue;
    }

    // AI writing is a workshop for general texts. No part of the product may reach it, and only
    // the operator's two commands, each with its approved list, may really send.
    if (spec.startsWith("@arthaveda/writing")) {
      const isWorkshop = /^scripts\/ai-writing[a-z-]*\.ts$/.test(norm);
      const maySend = ["scripts/ai-writing.ts", "scripts/second-set-reading.ts"].includes(norm);
      if (!(isWorkshop || maySend) || (spec !== "@arthaveda/writing" && !maySend)) {
        errors.push(`${norm}: forbidden import of AI writing "${spec}"`);
      }
    }
    if (norm.startsWith("packages/writing/")) {
      // It takes no order and saves nothing, so it knows neither the database nor the engine.
      if (spec !== "@arthaveda/core") errors.push(`${norm}: forbidden import in writing "${spec}"`);
    }

    if (norm.startsWith("packages/core/")) {
      if (!isNode) {
        errors.push(`${norm}: core may import only node built-ins, got "${spec}"`);
      }
    } else if (norm.startsWith("packages/database/")) {
      const allowAppwrite = norm.startsWith("packages/database/src/appwrite/");
      const allowed =
        isNode ||
        spec === "@arthaveda/core" ||
        (/^node-appwrite(\/file)?$/.test(spec) && allowAppwrite);
      if (!allowed) {
        errors.push(`${norm}: forbidden import in database "${spec}"`);
      }
    } else if (norm.startsWith("infrastructure/appwrite/")) {
      const allowAppwrite = norm.startsWith("infrastructure/appwrite/src/hosted/");
      const allowed =
        isNode ||
        spec === "@arthaveda/core" ||
        spec === "@arthaveda/database" ||
        (spec === "@arthaveda/database/appwrite" && allowAppwrite) ||
        (spec === "node-appwrite" && allowAppwrite);
      if (!allowed) {
        errors.push(`${norm}: forbidden import in infrastructure "${spec}"`);
      }
    } else if (norm.startsWith("functions/")) {
      const allowed =
        isNode ||
        spec === "@arthaveda/core" ||
        spec === "@arthaveda/database" ||
        spec === "@arthaveda/database/appwrite" ||
        // The report engine calculates. The entry that can really send is for operators only.
        ((spec === "@arthaveda/astrology" || spec === "@arthaveda/interpretation") &&
          norm.startsWith("functions/report-engine/")) ||
        // Only one Function makes PDFs, so only that one carries the renderer and the fonts.
        (spec === "@arthaveda/pdf" && norm.startsWith("functions/report-engine/"));
      if (!allowed) {
        errors.push(`${norm}: forbidden import in function "${spec}"`);
      }
    } else if (norm.startsWith("apps/web/")) {
      const forbidden =
        spec === "node-appwrite" ||
        spec === "@arthaveda/database" ||
        spec === "@arthaveda/infrastructure" ||
        spec === "@arthaveda/report-engine" ||
        spec === "@arthaveda/delivery-engine" ||
        spec === "@arthaveda/places" ||
        spec === "@arthaveda/pdf" ||
        spec.startsWith("@arthaveda/interpretation") ||
        spec.startsWith("@arthaveda/astrology");
      if (forbidden) {
        errors.push(`${norm}: forbidden import in apps/web "${spec}"`);
      }
      if (spec.startsWith("@arthaveda/database/")) {
        errors.push(`${norm}: forbidden import in apps/web "${spec}"`);
      }
      // Browser code may use the types of the two APIs, never a server package.
      const client = sf.statements.some(
        (s) =>
          ts.isExpressionStatement(s) &&
          ts.isStringLiteral(s.expression) &&
          s.expression.text === "use client",
      );
      if (client && spec.startsWith("@arthaveda/") && !CONTRACTS.has(spec)) {
        errors.push(`${norm}: forbidden import in a client file "${spec}"`);
      }
    } else if (norm.startsWith("packages/admin/") || norm.startsWith("packages/checkout/")) {
      const allowed =
        isNode ||
        spec === "@arthaveda/core" ||
        spec === "@arthaveda/database" ||
        spec === "@arthaveda/database/appwrite" ||
        (spec === "@arthaveda/places" && norm.startsWith("packages/checkout/"));
      if (!allowed) errors.push(`${norm}: forbidden import in a server package "${spec}"`);
    } else if (norm.startsWith("packages/places/")) {
      if (spec !== "@arthaveda/core") errors.push(`${norm}: forbidden import in places "${spec}"`);
    } else if (norm.startsWith("packages/astrology/")) {
      const allowed =
        isNode ||
        spec === "@arthaveda/core" ||
        spec === "@arthaveda/database" ||
        // Our second opinion about the sky. Only one file needs it.
        (spec === "astronomy-engine" && norm === "packages/astrology/src/sky.ts");
      if (!allowed) errors.push(`${norm}: forbidden import in astrology "${spec}"`);
    } else if (norm.startsWith("packages/pdf/")) {
      // It gets a report and gives back pages. It reaches neither the database nor the internet.
      const allowed =
        (isNode && !/^node:(http|https|http2|net|tls|dgram|dns)\b/.test(spec)) ||
        spec === "@arthaveda/core" ||
        spec === "@myriaddreamin/typst-ts-node-compiler" ||
        spec === "@hyzyla/pdfium";
      if (!allowed) errors.push(`${norm}: forbidden import in pdf "${spec}"`);
    } else if (norm.startsWith("packages/interpretation/")) {
      // It reads findings and content. It saves nothing, so it cannot reach the database.
      const allowed = isNode || spec === "@arthaveda/core" || spec === "@arthaveda/astrology";
      if (!allowed) errors.push(`${norm}: forbidden import in interpretation "${spec}"`);
    } else if (norm.startsWith("packages/accounts/")) {
      // Accounts build on checkout, never the other way round, and know nothing about admin.
      const allowed =
        isNode ||
        spec === "@arthaveda/core" ||
        spec === "@arthaveda/database" ||
        spec === "@arthaveda/checkout" ||
        spec === "@arthaveda/checkout/contract";
      if (!allowed) errors.push(`${norm}: forbidden import in accounts "${spec}"`);
    }
  }

  return errors;
}

describe("workspace boundaries (T-A1)", () => {
  it("the calculation package gives out nothing that sends, or that passes as simulated", () => {
    for (const name of ["createLiveSender", "aroundSimulated", "asSimulated"]) {
      expect(Object.keys(astrology), name).not.toContain(name);
    }
  });

  it("the workshop's normal entry cannot send anything real", () => {
    expect(Object.keys(writing)).not.toContain("createGeminiSender");
    expect(Object.keys(writing)).not.toContain("createGroqSender");
  });

  it("enforces import boundaries and erasable syntax across all workspace files", () => {
    const dirs = [
      "packages/core/src",
      "packages/database/src",
      "packages/admin/src",
      "packages/checkout/src",
      "packages/accounts/src",
      "packages/astrology/src",
      "packages/places/src",
      "packages/interpretation/src",
      "packages/pdf/src",
      "packages/writing/src",
      "infrastructure/appwrite/src",
      "functions/report-engine/src",
      "functions/delivery-engine/src",
      "scripts",
      "apps/web",
    ];
    const errors: string[] = [];
    for (const dir of dirs) {
      for (const file of listTsFiles(join(ROOT, dir))) {
        const rel = normalizePosix(relative(ROOT, file));
        if (rel.startsWith("apps/web/") && rel.includes("/.next/")) continue;
        errors.push(...checkSourceBoundaries(rel, readFileSync(file, "utf8")));
      }
    }
    expect(errors).toEqual([]);
  });

  it("lets no file reached from a client file bring server code along", () => {
    const web = join(ROOT, "apps/web/src");
    const sources = new Map(
      listTsFiles(web).map((file) => [normalizePosix(file), readFileSync(file, "utf8")]),
    );
    const isClient = (code: string) => /^\s*(\/\*[\s\S]*?\*\/\s*)*"use client"/.test(code);
    const open = [...sources].filter(([, code]) => isClient(code)).map(([file]) => file);
    expect(open.length).toBeGreaterThan(20);
    const seen = new Set(open);
    const errors: string[] = [];
    for (const file of open) {
      const tree = ts.createSourceFile(file, sources.get(file)!, ts.ScriptTarget.Latest, true);
      for (const part of tree.statements) {
        if (!ts.isImportDeclaration(part) && !ts.isExportDeclaration(part)) continue;
        const from = part.moduleSpecifier;
        if (!from || !ts.isStringLiteral(from)) continue;
        // A type is gone before the browser gets the file.
        if (ts.isImportDeclaration(part) ? part.importClause?.isTypeOnly : part.isTypeOnly)
          continue;
        if (from.text.startsWith("@arthaveda/") && !CONTRACTS.has(from.text)) {
          errors.push(`${normalizePosix(relative(ROOT, file))}: ${from.text}`);
        }
        if (!/^(@\/|\.)/.test(from.text)) continue;
        const target = normalizePosix(
          from.text.startsWith("@/")
            ? join(web, from.text.slice(2))
            : resolve(file, "..", from.text),
        );
        const found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
          .map((ending) => target + ending)
          .find((name) => sources.has(name));
        if (found && !seen.has(found)) {
          seen.add(found);
          open.push(found);
        }
      }
    }
    expect(errors).toEqual([]);
  });

  it("catches deliberately bad imports and non-erasable syntax", () => {
    expect(
      checkSourceBoundaries("packages/core/src/bad.ts", `import { Client } from "node-appwrite";`),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries("packages/database/src/bad.ts", `import { x } from "node-appwrite";`),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries(
        "packages/database/src/appwrite/ok.ts",
        `import { Client } from "node-appwrite";`,
      ),
    ).toEqual([]);
    expect(
      checkSourceBoundaries(
        "infrastructure/appwrite/src/bad.ts",
        `import { Client } from "node-appwrite";`,
      ),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries(
        "infrastructure/appwrite/src/hosted/ok.ts",
        `import { Client } from "node-appwrite";`,
      ),
    ).toEqual([]);
    expect(
      checkSourceBoundaries(
        "functions/report-engine/src/bad.ts",
        `import { x } from "@arthaveda/delivery-engine";`,
      ),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries(
        "functions/delivery-engine/src/bad.ts",
        `import { x } from "../../../apps/web/environment.ts";`,
      ),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries("apps/web/bad.ts", `import { Client } from "node-appwrite";`),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries(
        "apps/web/src/client.tsx",
        `"use client";\nimport { handleAdmin } from "@arthaveda/admin";`,
      ),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries(
        "apps/web/src/client.tsx",
        `"use client";\nimport type { Me } from "@arthaveda/admin/contract";`,
      ),
    ).toEqual([]);
    expect(
      checkSourceBoundaries("apps/web/bad.ts", `import { x } from "@arthaveda/database/appwrite";`),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries("packages/admin/src/bad.ts", `import { x } from "node-appwrite";`),
    ).not.toEqual([]);
    const other = [
      ["packages/checkout/src/bad.ts", `import { x } from "@arthaveda/admin";`],
      ["packages/admin/src/bad.ts", `import { x } from "@arthaveda/checkout";`],
      ["packages/checkout/src/bad.ts", `import { x } from "node-appwrite";`],
      ["packages/checkout/src/bad.ts", `import { x } from "@arthaveda/accounts";`],
      ["packages/admin/src/bad.ts", `import { x } from "@arthaveda/accounts";`],
      ["packages/accounts/src/bad.ts", `import { x } from "@arthaveda/admin";`],
      ["packages/accounts/src/bad.ts", `import { x } from "node-appwrite";`],
      // Nothing that answers a browser can reach the astrology connection.
      ...["core", "database", "admin", "checkout", "accounts"].map(
        (name) =>
          [`packages/${name}/src/bad.ts`, `import { x } from "@arthaveda/astrology";`] as const,
      ),
      ["apps/web/src/bad.ts", `import { x } from "@arthaveda/astrology";`],
      ["apps/web/src/bad.ts", `import { x } from "@arthaveda/astrology/live";`],
      ["functions/delivery-engine/src/bad.ts", `import { x } from "@arthaveda/astrology";`],
      ["functions/report-engine/src/bad.ts", `import { x } from "@arthaveda/astrology/live";`],
      ["infrastructure/appwrite/src/bad.ts", `import { x } from "@arthaveda/astrology";`],
      ["packages/astrology/src/bad.ts", `import { x } from "@arthaveda/checkout";`],
      ["packages/interpretation/src/bad.ts", `import { x } from "@arthaveda/database";`],
      ["packages/astrology/src/bad.ts", `import { x } from "@arthaveda/interpretation";`],
      ["packages/admin/src/bad.ts", `import { x } from "@arthaveda/interpretation";`],
      ["functions/delivery-engine/src/bad.ts", `import { x } from "@arthaveda/interpretation";`],
      ["apps/web/src/bad.ts", `import { x } from "@arthaveda/interpretation";`],
      ["packages/astrology/src/runner.ts", `import { x } from "astronomy-engine";`],
      // Pages are made in one place, which reaches no data and no network.
      ["functions/delivery-engine/src/bad.ts", `import { x } from "@arthaveda/pdf";`],
      ["apps/web/src/bad.ts", `import { x } from "@arthaveda/pdf";`],
      ["packages/checkout/src/bad.ts", `import { x } from "@arthaveda/pdf";`],
      ["packages/pdf/src/bad.ts", `import { x } from "@arthaveda/database";`],
      ["packages/pdf/src/bad.ts", `import { x } from "node:https";`],
      // Nothing of the product can reach an AI provider, and the workshop knows no order.
      ...[
        "packages/core/src",
        "packages/database/src",
        "packages/admin/src",
        "packages/checkout/src",
        "packages/accounts/src",
        "packages/astrology/src",
        "packages/interpretation/src",
        "packages/places/src",
        "infrastructure/appwrite/src",
        "functions/report-engine/src",
        "functions/delivery-engine/src",
        "apps/web/src",
        "scripts",
      ].flatMap((folder) =>
        ["@arthaveda/writing", "@arthaveda/writing/live"].map(
          (name) => [`${folder}/bad.ts`, `import { x } from "${name}";`] as const,
        ),
      ),
      ["scripts/ai-writing-runs.ts", `import { x } from "@arthaveda/writing/live";`],
      ["scripts/ai-writing-second-set.ts", `import { x } from "@arthaveda/writing/live";`],
      ["scripts/second-set-hosted.ts", `import { x } from "@arthaveda/writing/live";`],
      ["scripts/ai-writing-runs.ts", `import "../packages/writing/src/senders/groq.ts";`],
      ["packages/writing/src/index.ts", `export * from "./senders/live.ts";`],
      ["packages/writing/src/senders/simulated.ts", `import { x } from "./gemini.ts";`],
      ["packages/writing/src/bad.ts", `import { x } from "@arthaveda/database";`],
      ["packages/writing/src/bad.ts", `import { readFileSync } from "node:fs";`],
      ["packages/places/src/bad.ts", `import { x } from "@arthaveda/database";`],
      ["packages/admin/src/bad.ts", `import { x } from "@arthaveda/places";`],
      ["functions/report-engine/src/bad.ts", `import { x } from "@arthaveda/places";`],
      ["apps/web/src/bad.ts", `import { x } from "@arthaveda/places";`],
      ["packages/astrology/src/index.ts", `export * from "./senders/live.ts";`],
      ["packages/astrology/src/senders/simulated.ts", `import { x } from "./live.ts";`],
      ["packages/astrology/src/runner.ts", `import { x } from "./testing.ts";`],
      ["functions/report-engine/src/bad.ts", `import { x } from "@arthaveda/astrology/testing";`],
      ["apps/web/src/bad.ts", `import "file:///C:/x/packages/astrology/src/senders/live.ts";`],
      ["apps/web/src/bad.ts", `import "/packages/astrology/src/senders/live.ts";`],
      ["functions/report-engine/src/bad.ts", "await import(`@arthaveda/astrology/live`);"],
      ["functions/report-engine/src/bad.ts", "await import(`@arthaveda/${name}`);"],
      ["functions/report-engine/src/bad.ts", "const n = '@arthaveda/astrology/live'; import(n);"],
      ["functions/report-engine/src/bad.ts", `import { createRequire } from "node:module";`],
      ["apps/web/src/bad.ts", `const x = require("@arthaveda/astrology");`],
      ["apps/web/src/bad.ts", `import "@/../../../packages/astrology/src/senders/live.ts";`],
      [
        "apps/web/src/client.tsx",
        `"use client";\nimport { handleCheckout } from "@arthaveda/checkout";`,
      ],
    ] as const;
    for (const [file, text] of other) {
      expect(checkSourceBoundaries(file, text), text).not.toEqual([]);
    }
    expect(
      checkSourceBoundaries("packages/core/src/e.ts", `export enum Foo { A = 1 }`),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries(
        "packages/core/src/n.ts",
        `export namespace Bar { export const a = 1; }`,
      ),
    ).not.toEqual([]);
    expect(
      checkSourceBoundaries(
        "packages/core/src/p.ts",
        `export class Baz { constructor(public readonly x: number) {} }`,
      ),
    ).not.toEqual([]);
  });
});

describe("approved dependencies (T-A2)", () => {
  it("adds only node-appwrite@33.1.0 and rolldown@1.5.1 and preserves Phase 01 versions", () => {
    const oldLock = JSON.parse(
      execFileSync("git", ["show", "6fb6a4e:package-lock.json"], {
        cwd: ROOT,
        encoding: "utf8",
        maxBuffer: 20 * 1024 * 1024,
      }),
    ) as { packages: Record<string, { version?: string; link?: boolean }> };
    const newLock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as {
      packages: Record<string, { version?: string; link?: boolean }>;
    };

    // Removed in Phase 13, because nothing used it.
    const removed = ["framer-motion", "motion", "motion-dom", "motion-utils"];
    const changed: string[] = [];
    for (const [key, oldMeta] of Object.entries(oldLock.packages)) {
      if (key === "" || key === "apps/web") continue;
      if (removed.includes(key.replace("node_modules/", "")) && !newLock.packages[key]) continue;
      const newMeta = newLock.packages[key];
      if (!newMeta || newMeta.version !== oldMeta.version) {
        changed.push(`${key}: ${oldMeta.version} -> ${newMeta?.version ?? "REMOVED"}`);
      }
    }
    expect(changed).toEqual([]);

    const rootPkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      devDependencies: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(rootPkg.dependencies).toBeUndefined();
    expect(rootPkg.devDependencies.rolldown).toBe("1.5.1");

    const dbPkg = JSON.parse(
      readFileSync(join(ROOT, "packages/database/package.json"), "utf8"),
    ) as {
      dependencies: Record<string, string>;
    };
    expect(dbPkg.dependencies).toEqual({
      "@arthaveda/core": "0.0.0",
      "node-appwrite": "33.1.0",
    });

    const astrologyPkg = JSON.parse(
      readFileSync(join(ROOT, "packages/astrology/package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    // The owner approved it on 25 December 2026. MIT licence, and it needs nothing else.
    expect(astrologyPkg.dependencies).toEqual({
      "@arthaveda/core": "0.0.0",
      "@arthaveda/database": "0.0.0",
      "astronomy-engine": "2.1.19",
    });

    const writingPkg = JSON.parse(
      readFileSync(join(ROOT, "packages/writing/package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(writingPkg.dependencies).toEqual({ "@arthaveda/core": "0.0.0" });

    const corePkg = JSON.parse(readFileSync(join(ROOT, "packages/core/package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    expect(corePkg.dependencies).toBeUndefined();
  });
});

describe("plain Node 24 loading (T-A3)", () => {
  it("loads every new workspace entry point directly with Node 24 type stripping", () => {
    const entries = [
      "packages/core/src/index.ts",
      "packages/database/src/index.ts",
      "packages/admin/src/index.ts",
      "packages/checkout/src/index.ts",
      "packages/accounts/src/index.ts",
      "packages/places/src/index.ts",
      "packages/astrology/src/index.ts",
      "packages/interpretation/src/index.ts",
      "packages/astrology/src/senders/live.ts",
      "packages/writing/src/index.ts",
      "packages/writing/src/senders/live.ts",
      "infrastructure/appwrite/src/index.ts",
      "functions/report-engine/src/index.ts",
      "functions/delivery-engine/src/index.ts",
    ];
    for (const entry of entries) {
      const url = pathToFileURL(join(ROOT, entry)).href;
      execFileSync(
        process.execPath,
        ["--input-type=module", "-e", `await import(${JSON.stringify(url)});`],
        {
          cwd: ROOT,
          stdio: "pipe",
        },
      );
    }
  }, 60_000);
});
