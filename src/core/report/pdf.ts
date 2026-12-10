/**
 * PDF writer (Section 25.7, Phase 5).
 *
 * Mapper makes the PDF itself, so the build needs no extra package. The
 * writer uses the two standard Helvetica fonts, A4 pages and plain text.
 * All text is ASCII, so a character count is a byte count.
 */

export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
  /** Extra space above this line, in points. */
  spaceBefore?: number;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 56;
const TOP = PAGE_HEIGHT - MARGIN;
const BOTTOM = MARGIN;

/** Replace text that the standard PDF fonts cannot show. */
export function toPdfText(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E]/g, "?");
}

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Average glyph width for Helvetica is close to half the font size. */
function wrapText(value: string, size: number): string[] {
  const maxChars = Math.max(20, Math.floor((PAGE_WIDTH - MARGIN * 2) / (size * 0.5)));
  const words = value.split(/\s+/).filter((word) => word !== "");
  if (words.length === 0) {
    return [""];
  }

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current === "" ? word : `${current} ${word}`;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current !== "") {
      lines.push(current);
    }
    current = word;
  }

  if (current !== "") {
    lines.push(current);
  }

  return lines;
}

function number(value: number): string {
  return value.toFixed(2);
}

function pageStream(content: string): string {
  return `<< /Length ${content.length} >>\nstream\n${content}endstream`;
}

/** Build a PDF document from text lines. */
export function renderPdf(lines: readonly PdfLine[]): Uint8Array {
  const pages: string[] = [];
  let content = "";
  let y = TOP;

  const finishPage = () => {
    pages.push(content);
    content = "";
    y = TOP;
  };

  for (const line of lines) {
    const size = line.size ?? 11;
    const leading = size * 1.5;

    if (line.spaceBefore !== undefined) {
      y -= line.spaceBefore;
    }

    for (const part of wrapText(toPdfText(line.text), size)) {
      if (y - leading < BOTTOM) {
        finishPage();
      }
      content += `BT /${line.bold === true ? "F2" : "F1"} ${size} Tf ${number(MARGIN)} ${number(y)} Td (${escapeText(part)}) Tj ET\n`;
      y -= leading;
    }
  }

  pages.push(content);

  const pageCount = pages.length;
  const firstPageObject = 5;
  const kids = pages
    .map((_, index) => `${firstPageObject + index * 2} 0 R`)
    .join(" ");

  const objects: string[] = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";

  pages.forEach((stream, index) => {
    const pageObject = firstPageObject + index * 2;
    objects[pageObject] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${number(PAGE_WIDTH)} ${number(PAGE_HEIGHT)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageObject + 1} 0 R >>`;
    objects[pageObject + 1] = pageStream(stream);
  });

  let output = "%PDF-1.4\n";
  const offsets: number[] = [];

  for (let index = 1; index < objects.length; index += 1) {
    offsets[index] = output.length;
    output += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }

  const xrefOffset = output.length;
  const total = objects.length;

  output += `xref\n0 ${total}\n`;
  output += "0000000000 65535 f \n";
  for (let index = 1; index < total; index += 1) {
    output += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(output);
}

/** Count the pages of a PDF that this writer made. */
export function pdfPageCount(bytes: Uint8Array): number {
  const text = new TextDecoder("latin1").decode(bytes);
  const match = /\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(text);
  return match === null ? 0 : Number(match[1]);
}
