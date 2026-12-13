const { buildSync } = require("esbuild"),
  fs = require("node:fs"),
  path = require("node:path");
const result = buildSync({
  entryPoints: ["webview/render.js"],
  bundle: true,
  minify: true,
  metafile: true,
  outfile: "out/render.js",
  target: "chrome114",
});
const licenses = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  if (!input.startsWith("node_modules/")) continue;
  let dir = path.dirname(input);
  while (dir !== "." && !fs.existsSync(path.join(dir, "package.json")))
    dir = path.dirname(dir);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json")));
  if (!pkg.name) continue;
  const license = fs
    .readdirSync(dir)
    .find((x) => /^licen[sc]e(-MIT)?(\.md|\.txt)?$/i.test(x));
  if (!license) throw Error(dir);
  licenses.set(
    pkg.name + " " + pkg.version,
    fs.readFileSync(path.join(dir, license), "utf8"),
  );
}
fs.writeFileSync(
  "out/THIRD_PARTY_NOTICES.txt",
  [...licenses].map(([k, v]) => k + "\n" + v).join("\n\n"),
);
