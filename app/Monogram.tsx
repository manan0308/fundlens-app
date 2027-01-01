import type { Fund } from "../lib/fundData";

const codes: Record<string, string> = {
  PPFAS: "PP", HDFC: "H", "ICICI Prudential": "IP", "Nippon India": "NI",
  "Kotak Mahindra": "K", SBI: "S", "Mirae Asset": "MA", "Aditya Birla Sun Life": "AB",
  DSP: "D", Axis: "A", "Motilal Oswal": "MO", quant: "Q", Tata: "T", UTI: "U", "360 ONE": "360",
};
const colors = ["#19479f", "#9f4041", "#00766d", "#45417c", "#ae5800", "#176481", "#8b3966", "#383c46"];
const shades: Record<string, string> = {
  PP: "#22345e", H: "#1a5ca8", IP: "#ac4516", NI: "#b0273a", K: "#006565", S: "#07759b", MA: "#ae5316",
};

/** Initials are a visual cue only. Fund names are always shown in full next to them. */
export default function Monogram({ fund }: { fund: Fund }) {
  const house = fund.amc.replace(/ Mutual Fund$/, "");
  const code = codes[house] || house.split(" ").map((word) => word[0]).join("").slice(0, 2).toUpperCase();
  const index = [...house].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  const shade = shades[code] ?? colors[index % colors.length];
  return <span className="monogram" aria-hidden="true" style={{ backgroundColor: shade }}>{code}</span>;
}
