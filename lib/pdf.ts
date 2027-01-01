/** A small PDF writer: A4 pages with text, rectangles and links in built-in Helvetica. */
export const PAGE = { width: 595, height: 842 };
type Rgb = readonly [number, number, number];
export type TextStyle = { size?: number; bold?: boolean; color?: Rgb };
type Page = { ops: string[]; links: string[] };
export type PdfDocument = {
  addPage: () => void;
  text: (x: number, y: number, value: string, style?: TextStyle) => void;
  rect: (x: number, y: number, width: number, height: number, color: Rgb) => void;
  link: (x: number, y: number, width: number, height: number, url: string) => void;
  onEveryPage: (draw: (page: number, pages: number) => void) => void;
  bytes: () => Uint8Array<ArrayBuffer>;
};

/** Built-in PDF fonts have no rupee sign and only Latin letters. */
export const pdfSafe = (value: string): string =>
  value
    .replace(/₹\s*/g, "Rs ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s/g, " ")
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, "?");

const INK: Rgb = [17, 17, 17];
const literal = (value: string): string =>
  `(${pdfSafe(value).replace(/[\\()]/g, "\\$&")})`;
const color = (rgb: Rgb): string => rgb.map((n) => (n / 255).toFixed(3)).join(" ");

export function createPdf(title: string): PdfDocument {
  const pages: Page[] = [{ ops: [], links: [] }];
  let current = pages[0];
  // Callers measure from the top left; PDF measures from the bottom left.
  const flip = (y: number): string => (PAGE.height - y).toFixed(2);

  const serialise = (): string => {
    const objects: string[] = [];
    const pageId = (i: number): number => 5 + i * 2;
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[2] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] >>`;
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    pages.forEach((page, i) => {
      const content = page.ops.join("\n");
      objects[pageId(i)] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId(i) + 1} 0 R /Annots [${page.links.join(" ")}] >>`;
      objects[pageId(i) + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    });
    const info = objects.push(`<< /Title ${literal(title)} /Producer (FundLens) >>`) - 1;
    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    for (let id = 1; id < objects.length; id++) {
      offsets.push(out.length);
      out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
    }
    const start = out.length;
    const entries = offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("");
    return `${out}xref\n0 ${objects.length}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${objects.length} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  };

  return {
    addPage: () => {
      current = { ops: [], links: [] };
      pages.push(current);
    },
    text: (x, y, value, { size = 10, bold = false, color: rgb = INK } = {}) => {
      current.ops.push(
        `BT /${bold ? "F2" : "F1"} ${size} Tf ${color(rgb)} rg ${x.toFixed(2)} ${flip(y)} Td ${literal(value)} Tj ET`,
      );
    },
    rect: (x, y, width, height, rgb) => {
      current.ops.push(
        `${color(rgb)} rg ${x.toFixed(2)} ${flip(y + height)} ${width.toFixed(2)} ${height.toFixed(2)} re f`,
      );
    },
    link: (x, y, width, height, url) => {
      const target = new URL(url).href; // Percent-encodes anything outside ASCII.
      current.links.push(
        `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${x.toFixed(2)} ${flip(y + height)} ${(x + width).toFixed(2)} ${flip(y)}] /A << /S /URI /URI ${literal(target)} >> >>`,
      );
    },
    onEveryPage: (draw) => {
      pages.forEach((page, i) => {
        current = page;
        draw(i + 1, pages.length);
      });
    },
    // Every character is at most 0xFF, so characters and bytes line up.
    bytes: () => Uint8Array.from(serialise(), (char) => char.charCodeAt(0)),
  };
}
