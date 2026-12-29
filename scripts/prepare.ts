import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { validateCatalogue, validateManifest } from "../lib/fundData.ts";
import { validateStocks } from "../lib/stockLookthrough.ts";
import { sample } from "./sample.ts";

// Public FundLens runtime assets only. No AMC workbooks or investor files.
const origin = "https://www.mananagarwal.in/ai-tinkering/demos/fundlens/data/runtime/";
const asOf = "2026-11-30";
const sources = [
  ["catalogue-2f32f708254b1df0.json", "d25704e4ce9d594f698a728473ed1599eba0808f34cb63dc14a52d3ae7742349"],
  ["stocks-de57833541e69db9.json", "8de3f19ac9ad81862de60a691dfc31bd885e9c556a3c800d557077604faa10a2"],
] as const;
const demo = process.argv.includes("--sample");
const root = new URL("../.snapshot/", import.meta.url);
const out = new URL((demo ? "sample" : "full") + "/data/", root);
const hash = (data: string) => createHash("sha256").update(data).digest("hex");
await mkdir(new URL("runtime/", out), { recursive: true });

async function get([name, digest]: (typeof sources)[number]): Promise<unknown> {
  const cache = new URL(name, root);
  let raw = await readFile(cache, "utf8").catch(() => "");
  if (hash(raw) !== digest) {
    const response = await fetch(origin + name, {
      signal: AbortSignal.timeout(60000),
      redirect: "error",
    });
    if (!response.ok) throw new Error(name + " HTTP " + response.status);
    raw = await response.text();
    if (hash(raw) !== digest) throw new Error(name + " failed its integrity check");
    await writeFile(cache, raw);
  }
  return JSON.parse(raw);
}

const [catalogue, stocks] = demo ? sample(asOf) : await Promise.all(sources.map(get)).catch(error => {
  console.error("The pinned November 2026 files are unavailable. For fictional data, run npm run dev:sample or npm run build:sample.");
  throw error;
});
const funds = validateCatalogue(catalogue, asOf).funds;
const holdings = validateStocks(stocks, asOf).funds;
const ids = new Map(funds.map(f => [f.id, f]));
if (funds.length !== (demo ? 3 : 534) || holdings.length !== funds.length ||
    holdings.some(f => {
      const entry = ids.get(f.id);
      return !entry || entry.name !== f.name || entry.status !== "verified" ||
        (!demo && (!entry.source || entry.source.url !== f.source?.url)) ||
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
  asOf, stockFundCount: holdings.length,
  catalogueUrl: await emit("catalogue", catalogue),
  stocksUrl: await emit("stocks", stocks),
});
await writeFile(new URL("runtime-manifest.json", out), JSON.stringify(manifest) + "\n");
console.log(demo ? "Fictional sample data" : asOf, funds.length, "funds,", holdings.reduce((n, f) => n + f.holdingCount, 0), "holdings");

// Retain notices with the web fonts, icons and bundled libraries.
const packages = ["@fontsource/ibm-plex-sans", "@fontsource/ibm-plex-mono", "react", "react-dom", "scheduler", "lucide-react", "tailwindcss"];
const notices = await Promise.all(packages.map(async name =>
  name + "\n\n" + await readFile(new URL("../node_modules/" + name + "/LICENSE", import.meta.url), "utf8")
));
await writeFile(new URL("../third-party-notices.txt", out), notices.join("\n\n"));
