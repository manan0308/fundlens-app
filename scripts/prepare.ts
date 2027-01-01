import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { validateCatalogue, validateManifest } from "../lib/fundData.ts";
import { validateStocks } from "../lib/stockLookthrough.ts";

// Public FundLens runtime assets only. No AMC workbooks or investor files.
const origin = "https://www.mananagarwal.in/ai-tinkering/fundlens/data/";
let asOf = "2026-11-30";
const publicEdition = [
  ["catalogue-2f32f708254b1df0.json", "d25704e4ce9d594f698a728473ed1599eba0808f34cb63dc14a52d3ae7742349"],
  ["stocks-de57833541e69db9.json", "8de3f19ac9ad81862de60a691dfc31bd885e9c556a3c800d557077604faa10a2"],
] as const;
const candidate = [
  ["catalogue-7f761d08c7d6fcae.json", "b53bd222464bbd0c5921d34867070a4d05f1712e5ba8eb07a4f8ae40a7717fa3"],
  ["stocks-ef023f44c8c26386.json", "4756ef0a11d419dc8c4929ccf57e86091de57b532f897226178a52b67107302b"],
] as const;
const latest = process.argv.includes("--latest");
const sameDay = process.argv.includes("--same-day");
if (sameDay && latest) throw new Error("Use one release mode at a time");
const root = new URL("../.snapshot/", import.meta.url);
// A locally seeded candidate must never enter the default build, even on a reused checkout.
const out = new URL(sameDay ? "candidate/data/" : "full/data/", root);
const hash = (data: string) => createHash("sha256").update(data).digest("hex");
await mkdir(new URL("runtime/", out), { recursive: true });

// The archived release pins the entire file. Rolling editions publish a
// content-addressed path derived from the compact JSON before the final LF.
function matches(raw: string, digest: string) {
  return digest.length === 64 ? hash(raw) === digest :
    raw.endsWith("\n") && hash(raw.slice(0, -1)).slice(0, 16) === digest;
}

async function get([name, digest]: readonly [string, string]): Promise<unknown> {
  const cache = new URL(name, root);
  let raw = await readFile(cache, "utf8").catch(() => "");
  if (!matches(raw, digest)) {
    if (sameDay) throw new Error("Missing or invalid local candidate: " + name);
    const response = await fetch(origin + "runtime/" + name, {
      signal: AbortSignal.timeout(60000),
      redirect: "error",
    });
    if (!response.ok) throw new Error(name + " HTTP " + response.status);
    raw = await response.text();
    if (!matches(raw, digest)) throw new Error(name + " failed its integrity check");
    await writeFile(cache, raw);
  }
  return JSON.parse(raw);
}

let requested: readonly (readonly [string, string])[] = publicEdition;
let expected = 534;
let classificationAsOf = "2026-06-30";
let classificationUrl = "https://www.amfiindia.com/otherdata/categorisation-of-stocks";
let localManifest: string | null = null;
if (sameDay) {
  // Keep the audited manifest byte-for-byte, including the upstream ranking digest.
  localManifest = await readFile(new URL("same-day/runtime-manifest.json", root), "utf8");
  if (hash(localManifest) !== "d9007b9592eaa15e41d7305e5097f0a099805fcd5bce6ec38cc8ce04689679f5")
    throw new Error("Wrong November candidate manifest");
  const release = validateManifest(JSON.parse(localManifest));
  if (release.asOf !== asOf || release.classificationAsOf !== asOf ||
      !release.classificationUrl || release.stockFundCount !== expected ||
      release.catalogueUrl !== "/data/runtime/" + candidate[0][0] ||
      release.stocksUrl !== "/data/runtime/" + candidate[1][0])
    throw new Error("Wrong local candidate files, date or provenance");
  classificationAsOf = release.classificationAsOf;
  classificationUrl = release.classificationUrl;
  requested = candidate;
}
if (latest) {
  const response = await fetch(origin + "runtime-manifest.json", {
    redirect: "error", signal: AbortSignal.timeout(30000), cache: "no-store",
  });
  if (!response.ok) throw new Error("Latest disclosure manifest unavailable");
  const release = validateManifest(await response.json());
  if (release.asOf < asOf || release.stockFundCount < 500)
    throw new Error("Unexpected release date or coverage");
  asOf = release.asOf;
  expected = release.stockFundCount;
  if (release.classificationAsOf === release.asOf && !release.classificationUrl)
    throw new Error("Missing same-day classification source");
  classificationAsOf = release.classificationAsOf ?? classificationAsOf;
  classificationUrl = release.classificationUrl ?? classificationUrl;
  requested = [release.catalogueUrl, release.stocksUrl].map(path => {
    const name = path.slice("/data/runtime/".length);
    return [name, name.slice(-21, -5)] as const;
  });
}
const [catalogue, stocks] = await Promise.all(requested.map(get));
const funds = validateCatalogue(catalogue, asOf).funds;
const holdings = validateStocks(stocks, asOf).funds;
const ids = new Map(funds.map(f => [f.id, f]));
if (funds.length !== expected || holdings.length !== funds.length ||
    holdings.some(f => {
      const entry = ids.get(f.id);
      return !entry || entry.name !== f.name || entry.status !== "verified" ||
        !entry.source || entry.source.url !== f.source?.url ||
        !f.holdingCount || f.holdings.some(row => !row.name.trim());
    })) {
  throw new Error("Mismatched fund and stock disclosures");
}
async function emit(prefix: string, value: unknown) {
  const json = JSON.stringify(value);
  const path = "runtime/" + prefix + "-" + hash(json).slice(0, 16) + ".json";
  await writeFile(new URL(path, out), json + "\n");
  return "/data/" + path;
}
const manifest = validateManifest({
  asOf, stockFundCount: holdings.length, classificationAsOf, classificationUrl,
  catalogueUrl: await emit("catalogue", catalogue),
  stocksUrl: await emit("stocks", stocks),
});
await writeFile(new URL("runtime-manifest.json", out), localManifest ?? JSON.stringify(manifest) + "\n");
const runtime = new URL("runtime/", out);
for (const file of await readdir(runtime)) {
  if (/^(catalogue|stocks)-[a-f0-9]{16}\.json$/.test(file) &&
      ![manifest.catalogueUrl, manifest.stocksUrl].includes("/data/runtime/" + file))
    await unlink(new URL(file, runtime));
}
console.log(asOf, funds.length, "funds,", holdings.reduce((n, f) => n + f.holdingCount, 0), "holdings");

// Retain notices with the web fonts, icons and bundled libraries.
const packages = ["@fontsource/inter", "react", "react-dom", "scheduler", "lucide-react", "tailwindcss"];
const notices = await Promise.all(packages.map(async name =>
  name + "\n\n" + await readFile(new URL("../node_modules/" + name + "/LICENSE", import.meta.url), "utf8")
));
await writeFile(new URL("../third-party-notices.txt", out), notices.join("\n\n"));
