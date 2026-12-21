import { relative, resolve, dirname, sep } from "node:path";
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const publicImports = [
  {
    regex: "^@forge/[^/]+/(?!tokens[.]css$|components[.]css$)",
    message: "Use the package's public entry point."
  }
];

function restrictImports(directories, ...patterns) {
  return {
    files: directories.flatMap(dir => [`${dir}/**/*.ts`, `${dir}/**/*.tsx`]),
    rules: {
      "no-restricted-imports": ["error", { patterns: [...publicImports, ...patterns] }]
    }
  };
}

const webRestrictions = {
  group: ["@forge/db", "better-sqlite3", "drizzle-orm", "drizzle-orm/*"],
  message: "Web code accesses Forge through @forge/sdk."
};

const webRoot = resolve(import.meta.dirname, "apps/forge/web/src");

function relativeImports(context, inspect) {
  function check(node) {
    const source = node.source?.value;
    if (typeof source === "string" && source.startsWith(".")) {
      inspect(node, resolve(dirname(context.filename), source));
    }
  }
  return {
    ImportDeclaration: check,
    ExportNamedDeclaration: check,
    ExportAllDeclaration: check,
    ImportExpression: check
  };
}

const workspaceImports = {
  create(context) {
    const [directory, name] = relative(import.meta.dirname, context.filename).split(sep);
    const workspace = resolve(import.meta.dirname, directory, name);
    return relativeImports(context, (node, target) => {
      if (relative(workspace, target).split(sep)[0] === "..") {
        context.report({ node, message: "Use public exports across workspace boundaries." });
      }
    });
  }
};

const webLayers = {
  create(context) {
    const [layer, owner] = relative(webRoot, context.filename).split(sep);
    return relativeImports(context, (node, target) => {
      const [folder, feature, ...path] = relative(webRoot, target).split(sep);
      if (folder !== "features") return;
      if (layer === "shared") {
        context.report({ node, message: "Shared Web code cannot depend on features." });
      } else if (layer === "features" && feature !== owner && path.length &&
                 !/^index([.][jt]sx?)?$/.test(path.join("/"))) {
        context.report({ node, message: "Import another feature through its public index." });
      }
    });
  }
};

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: ["**/dist/**", "node_modules/**"]
  },
  {
    rules: {
      "no-undef": "off"
    }
  },
  restrictImports(["apps", "packages"]),
  {
    files: ["apps/**/*.ts", "apps/**/*.tsx", "packages/**/*.ts", "packages/**/*.tsx"],
    plugins: { forge: { rules: { "workspace-imports": workspaceImports, "web-layers": webLayers } } },
    rules: { "forge/workspace-imports": "error" }
  },
  restrictImports(["packages/ui/src"], {
    regex: "^(@forge/|node:|hono$|better-sqlite3$|drizzle-orm)",
    message: "Keep UI independent of Forge applications and infrastructure."
  }),
  restrictImports(["packages/sdk/src"], {
    regex: "^(@forge/(?!core$)|node:|hono$|better-sqlite3$|drizzle-orm)",
    message: "The SDK may depend on Core, never on server implementations."
  }),
  {
    files: ["features", "shared"].flatMap(dir => [
      `apps/forge/web/src/${dir}/**/*.ts`,
      `apps/forge/web/src/${dir}/**/*.tsx`
    ]),
    rules: { "forge/web-layers": "error" }
  },
  restrictImports(["packages/core/src"], {
    group: ["@forge/*", "node:*", "better-sqlite3", "drizzle-orm", "drizzle-orm/*", "hono"],
    message: "Keep core independent of application and infrastructure code."
  }),
  restrictImports(["apps/forge/web/src"], webRestrictions),
  {
    files: ["apps/forge/web/src/**/*.tsx"],
    ignores: ["**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "JSXOpeningElement[name.name=/^(button|input|select|textarea|form|progress|details|summary)$/]",
        message: "Use the corresponding @forge/ui control."
      }, {
        selector: "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='title']",
        message: "Use data-forge-hint for a Forge tooltip."
      }, {
        selector: "CallExpression[callee.object.name='window'][callee.property.name=/^(alert|confirm|prompt)$/]",
        message: "Use ForgeAlert or ForgeDialog."
      }]
    }
  },
  restrictImports(["app", "features", "shared"].map(dir => `apps/forge/web/src/${dir}`), webRestrictions, {
    regex: "(^|/)App([.][jt]sx?)?$",
    caseSensitive: true,
    message: "Import the owning feature instead of the application entry point."
  }),
  restrictImports(["execution", "orchestration", "workspace", "integrations", "realtime"]
    .map(dir => `apps/forge/src/${dir}`), {
    regex: "(^|/)(routes/|app([.]js)?$)",
    message: "Keep HTTP routing in routes and app.ts."
  })
);
