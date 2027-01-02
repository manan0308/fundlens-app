import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { validateCatalogue, validateManifest } from "../lib/fundData.ts";
import { validateStocks } from "../lib/stockLookthrough.ts";

// Public FundLens runtime assets only. No AMC workbooks or investor files.
const origin = "https://www.mananagarwal.in/ai-tinkering/fundlens/data/";
let asOf = "2026-11-30";
const publicEdition = [
  ["catalogue-7f761d08c7d6fcae.json", "b53bd222464bbd0c5921d34867070a4d05f1712e5ba8eb07a4f8ae40a7717fa3"],
  ["stocks-ef023f44c8c26386.json", "4756ef0a11d419dc8c4929ccf57e86091de57b532f897226178a52b67107302b"],
] as const;
const manifestHash = "d9007b9592eaa15e41d7305e5097f0a099805fcd5bce6ec38cc8ce04689679f5";
const latest = process.argv.includes("--latest");
const sameDay = process.argv.includes("--same-day");
if (sameDay && latest) throw new Error("Use one release mode at a time");
const root = new URL("../.snapshot/", import.meta.url);
// The optional offline verification still writes to an isolated directory.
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
    if (sameDay) throw new Error("Missing or invalid archived file: " + name);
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
let classificationAsOf = asOf;
let classificationUrl = "https://www.stockscans.in/";
let classificationSha256: string | undefined = "f72b123ef08413c4098965c4b87916786170629984499c750755033a4963dad7";
if (sameDay) {
  const archived = await readFile(new URL("same-day/runtime-manifest.json", root), "utf8");
  if (hash(archived) !== manifestHash) throw new Error("Wrong November archive manifest");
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
  // Older manifests may omit both fields. Keep the original AMFI fallback.
  classificationAsOf = release.classificationAsOf ?? "2026-06-30";
  classificationUrl = release.classificationUrl ?? "https://www.amfiindia.com/otherdata/categorisation-of-stocks";
  classificationSha256 = undefined;
  if ("classificationSha256" in release) {
    const digest = release.classificationSha256;
    if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest))
      throw new Error("Invalid classification digest");
    classificationSha256 = digest;
  }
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
  asOf, stockFundCount: holdings.length, classificationAsOf, classificationUrl, classificationSha256,
  catalogueUrl: await emit("catalogue", catalogue),
  stocksUrl: await emit("stocks", stocks),
});
const serialized = JSON.stringify(manifest) + "\n";
if (!latest && hash(serialized) !== manifestHash) throw new Error("November manifest does not match its published digest");
await writeFile(new URL("runtime-manifest.json", out), serialized);
const runtime = new URL("runtime/", out);
for (const file of await readdir(runtime)) {
  if (/^(catalogue|stocks)-[a-f0-9]{16}\.json$/.test(file) &&
      ![manifest.catalogueUrl, manifest.stocksUrl].includes("/data/runtime/" + file))
    await unlink(new URL(file, runtime));
}
console.log(asOf, funds.length, "funds,", holdings.reduce((n, f) => n + f.holdingCount, 0), "holdings");

// Retain notices with the web fonts, icons and bundled libraries.
const packages = ["@fontsource-variable/inter", "react", "react-dom", "scheduler", "lucide-react", "tailwindcss"];
const notices = await Promise.all(packages.map(async name =>
  name + "\n\n" + await readFile(new URL("../node_modules/" + name + "/LICENSE", import.meta.url), "utf8")
));
await writeFile(new URL("../third-party-notices.txt", out), notices.join("\n\n"));
