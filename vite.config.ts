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
}

function extractSuiteTitle(source: string, fallbackName: string): string {
  const suiteBlockMatch = /\bsuite\s*\(\s*\{([\s\S]*?)\}\s*\)/m.exec(source);
  if (!suiteBlockMatch) return fallbackName;
  const titleMatch = /\btitle\s*:\s*(["'`])((?:\\.|(?!\1).)*)\1/.exec(suiteBlockMatch[1]);
  if (!titleMatch) return fallbackName;
  return titleMatch[2].trim() || fallbackName;
}

function readBuiltInSuites(testsDir: string): { suites: TestSuiteMeta[]; files: Map<string, string> } {
  const files = new Map<string, string>();
  const suites: TestSuiteMeta[] = [];

  if (!fs.existsSync(testsDir)) {
    return { suites, files };
  }

  const entries = fs
    .readdirSync(testsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".womts"))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  for (const file of entries) {
    const fullPath = path.join(testsDir, file);
    const content = fs.readFileSync(fullPath, "utf-8");
    const fallback = file.replace(/\.womts$/i, "");
    const name = extractSuiteTitle(content, fallback);
    suites.push({ file, name });
    files.set(file, content);
  }

  return { suites, files };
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
      const { suites, files } = readBuiltInSuites(testsDir);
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
    },
  };
}

export default defineConfig({
  base: BASE_PATH,
  plugins: [womTestsPlugin()],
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
