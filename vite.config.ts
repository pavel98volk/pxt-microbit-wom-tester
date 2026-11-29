import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const SIM_UPSTREAM = process.env.WOM_SIM_ORIGIN || "https://pavel98volk.github.io";
const BASE_PATH = "/pxt-microbit-wom-tester/";

const proxyConfig = {
  "/pxt-microbit-wom-sim": {
    target: SIM_UPSTREAM,
    changeOrigin: true,
    secure: true,
    autoRewrite: true,
  },
};

interface TestSuiteMeta {
  file: string;
  name: string;
  descriptionFile?: string;
}

function extractSuiteTitle(source: string, fallbackName: string): string {
  const suiteBlockMatch = /\bsuite\s*\(\s*\{([\s\S]*?)\}\s*\)/m.exec(source);
  if (!suiteBlockMatch) return fallbackName;
  const titleMatch = /\btitle\s*:\s*(["'`])((?:\\.|(?!\1).)*)\1/.exec(suiteBlockMatch[1]);
  if (!titleMatch) return fallbackName;
  return titleMatch[2].trim() || fallbackName;
}

function readBuiltInSuites(testsDir: string): {
  suites: TestSuiteMeta[];
  files: Map<string, string>;
  descriptions: Map<string, string>;
} {
  const files = new Map<string, string>();
  const descriptions = new Map<string, string>();
  const suites: TestSuiteMeta[] = [];

  if (!fs.existsSync(testsDir)) {
    return { suites, files, descriptions };
  }

  const descriptionsDir = path.join(testsDir, "descriptions");
  if (fs.existsSync(descriptionsDir)) {
    for (const d of fs.readdirSync(descriptionsDir, { withFileTypes: true })) {
      if (d.isFile() && d.name.endsWith(".md")) {
        descriptions.set(d.name, fs.readFileSync(path.join(descriptionsDir, d.name), "utf-8"));
      }
    }
  }

  const entries = fs
    .readdirSync(testsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".womts"))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  for (const file of entries) {
    const fullPath = path.join(testsDir, file);
    const content = fs.readFileSync(fullPath, "utf-8");
    const stem = file.replace(/\.womts$/i, "");
    const name = extractSuiteTitle(content, stem);
    const descFileName = `${stem}.md`;
    const meta: TestSuiteMeta = { file, name };
    if (descriptions.has(descFileName)) {
      meta.descriptionFile = `descriptions/${descFileName}`;
    }
    suites.push(meta);
    files.set(file, content);
  }

  return { suites, files, descriptions };
}

function womTestsPlugin(): Plugin {
  const testsDir = path.resolve(__dirname, "tests");

  const handleRequest = (reqUrl: string | undefined): { contentType: string; body: string } | null => {
    if (!reqUrl) return null;
    const cleanPath = reqUrl.split("?")[0];
    const rel = cleanPath.startsWith(BASE_PATH)
      ? cleanPath.slice(BASE_PATH.length)
      : cleanPath.replace(/^\/+/, "");

    if (rel === "tests/index.json") {
      const { suites } = readBuiltInSuites(testsDir);
      return {
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({ suites }, null, 2),
      };
    }

    if (rel.startsWith("tests/") && rel.endsWith(".womts")) {
      const file = path.basename(rel);
      const { files } = readBuiltInSuites(testsDir);
      const content = files.get(file);
      if (content !== undefined) {
        return {
          contentType: "text/plain; charset=utf-8",
          body: content,
        };
      }
    }

    if (rel.startsWith("tests/descriptions/") && rel.endsWith(".md")) {
      const file = path.basename(rel);
      const { descriptions } = readBuiltInSuites(testsDir);
      const content = descriptions.get(file);
      if (content !== undefined) {
        return {
          contentType: "text/markdown; charset=utf-8",
          body: content,
        };
      }
    }

    return null;
  };

  return {
    name: "wom-tests-plugin",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const hit = handleRequest(req.url);
        if (!hit) return next();
        res.statusCode = 200;
        res.setHeader("Content-Type", hit.contentType);
        res.end(hit.body);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const hit = handleRequest(req.url);
        if (!hit) return next();
        res.statusCode = 200;
        res.setHeader("Content-Type", hit.contentType);
        res.end(hit.body);
      });
    },
    generateBundle() {
      const { suites, files, descriptions } = readBuiltInSuites(testsDir);
      this.emitFile({
        type: "asset",
        fileName: ".nojekyll",
        source: "",
      });
      this.emitFile({
        type: "asset",
        fileName: "tests/index.json",
        source: JSON.stringify({ suites }, null, 2),
      });
      for (const [file, source] of files.entries()) {
        this.emitFile({
          type: "asset",
          fileName: `tests/${file}`,
          source,
        });
      }
      for (const [file, source] of descriptions.entries()) {
        this.emitFile({
          type: "asset",
          fileName: `tests/descriptions/${file}`,
          source,
        });
      }
    },
  };
}

export default defineConfig({
  base: BASE_PATH,
  plugins: [womTestsPlugin()],
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        wiki: path.resolve(__dirname, "wiki/index.html"),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: proxyConfig,
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: proxyConfig,
  },
});
