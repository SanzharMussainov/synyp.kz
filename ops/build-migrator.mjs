// Preserve npm's resolved directory layout, copying only the installed CLI dependency graph.
import fs from "node:fs";
import path from "node:path";
const root = "/app/node_modules",
  seen = new Set();
function copy(dir) {
  if (seen.has(dir)) return;
  seen.add(dir);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json")));
  fs.cpSync(dir, path.join("/migration-deps", path.relative(root, dir)), {
    recursive: true,
    filter: (p) => p === dir || path.basename(p) !== "node_modules",
  });
  for (const name of Object.keys({
    ...pkg.dependencies,
    ...pkg.optionalDependencies,
    ...pkg.peerDependencies,
  })) {
    let parent = dir;
    while (parent.startsWith("/app")) {
      const target = path.join(parent, "node_modules", name);
      if (fs.existsSync(path.join(target, "package.json"))) {
        copy(target);
        break;
      }
      parent = path.dirname(parent);
    }
  }
}
for (const name of ["prisma", "dotenv"]) copy(path.join(root, name));
