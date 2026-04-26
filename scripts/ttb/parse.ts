import { TTB_BASE } from "./client.ts";
import type { DetailRecord, LabelImage, SummaryRow } from "./types.ts";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (_, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? "";
  });
}

export function cleanText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ""))
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- search results page ----------

const TOTAL_RE =
  /(\d+)\s+to\s+(\d+)\s+of\s+(\d+)\s+\(Total Matching Records:\s+(\d+)\)/;
const NO_RESULTS_RE = /No results were found that match the search criteria/i;
const HAS_NEXT_RE = /pgfcn=nextset/;
const ROW_RE = /<a[^>]+ttbid=(\d+)[^>]*>(\d+)<\/a>([\s\S]*?)<\/tr>/g;
const TD_RE = /<td[^>]*>([\s\S]*?)<\/td>/g;

export type SearchSummary = { from: number; to: number; total: number };

export function parseSearchSummary(html: string): SearchSummary | null {
  if (NO_RESULTS_RE.test(html)) return { from: 0, to: 0, total: 0 };
  const m = TOTAL_RE.exec(html);
  if (!m) return null;
  return { from: +m[1], to: +m[2], total: +m[4] };
}

export function hasNextPage(html: string): boolean {
  return HAS_NEXT_RE.test(html);
}

export function parseSearchRows(html: string, isoDate: string): SummaryRow[] {
  const rows: SummaryRow[] = [];
  for (const match of html.matchAll(ROW_RE)) {
    const ttbid = match[1];
    const tail = match[3];
    const cells: string[] = [];
    for (const td of tail.matchAll(TD_RE)) cells.push(cleanText(td[1]));
    rows.push({
      source: "ttb",
      ttb_id: ttbid,
      permit_no: cells[0] || null,
      serial_no: cells[1] || null,
      completed_date: isoDate,
      fanciful_name: cells[3] || null,
      brand_name: cells[4] || null,
      origin_code: cells[5] || null,
      origin_desc: cells[6] || null,
      class_type_code: cells[7] || null,
      class_type_desc: cells[8] || null,
      detail_url: `${TTB_BASE}/viewColaDetails.do?action=publicDisplaySearchBasic&ttbid=${ttbid}`,
    });
  }
  return rows;
}

// ---------- detail page ----------
//
// The detail page is form-style: a `<strong>Label:</strong>` followed (after a
// help anchor and an optional `&nbsp;`) by the value text inside the same `<td>`.
// We grab the raw `<td>` HTML for each labelled row, strip everything up to and
// including the closing `</a>` of the help anchor, then clean what's left.

function extractField(html: string, label: string): string | null {
  const re = new RegExp(
    `<strong>\\s*${label.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\s*<\\/strong>([\\s\\S]*?)<\\/td>`,
    "i",
  );
  const m = re.exec(html);
  if (!m) return null;
  let chunk = m[1];
  // skip the inline help "?" anchor if present
  chunk = chunk.replace(/<a[^>]*help[^>]*>[\s\S]*?<\/a>/i, "");
  const v = cleanText(chunk);
  return v || null;
}

function extractQualifications(html: string): string[] {
  const sectionRe =
    /<strong>Qualifications:\s*<\/strong>[\s\S]*?<table[^>]*>([\s\S]*?)<\/table>/i;
  const sec = sectionRe.exec(html);
  if (!sec) return [];
  const out: string[] = [];
  for (const td of sec[1].matchAll(/<td[^>]*colspan="2"[^>]*>([\s\S]*?)<\/td>/g)) {
    const t = cleanText(td[1]);
    if (t && t !== "&nbsp;") out.push(t);
  }
  return out;
}

function extractPlantPrincipal(
  html: string,
): { permit_no: string | null; name: string | null; address: string | null } {
  const re = /Plant Registry\/Basic Permit\/Brewers No \(Principal Place of Business\):[\s\S]*?<\/strong>([\s\S]*?)<strong>/i;
  const m = re.exec(html);
  if (!m) return { permit_no: null, name: null, address: null };
  const block = m[1];
  const lines: string[] = [];
  for (const td of block.matchAll(/<td[^>]*colspan="2"[^>]*>([\s\S]*?)<\/td>/g)) {
    const t = cleanText(td[1]);
    if (t) lines.push(t);
  }
  // typical shape: [permit_no, distillery_name, addr1, "City, ST  zip"]
  return {
    permit_no: lines[0] ?? null,
    name: lines[1] ?? null,
    address: lines.slice(2).join(", ") || null,
  };
}

function extractContact(html: string): {
  name: string | null;
  phone: string | null;
  fax: string | null;
} {
  const sectionRe =
    /<strong>Contact Information:[\s\S]*?<\/strong>([\s\S]*?)(?=<\/div>)/i;
  const sec = sectionRe.exec(html);
  if (!sec) return { name: null, phone: null, fax: null };
  const block = sec[1];
  const cellRe = /<td[^>]*colspan="2"[^>]*>([\s\S]*?)<\/td>/g;
  let name: string | null = null;
  let phone: string | null = null;
  let fax: string | null = null;
  for (const td of block.matchAll(cellRe)) {
    const text = cleanText(td[1]);
    if (!text) continue;
    if (/^Phone Number:/i.test(text)) phone = text.replace(/^Phone Number:\s*/i, "") || null;
    else if (/^Fax Number:/i.test(text)) fax = text.replace(/^Fax Number:\s*/i, "") || null;
    else if (!name) name = text;
  }
  return { name, phone, fax };
}

export function parseDetail(html: string, ttbId: string): DetailRecord {
  return {
    source: "ttb-detail",
    ttb_id: ttbId,
    status: extractField(html, "Status:"),
    vendor_code: extractField(html, "Vendor Code:"),
    serial_no: extractField(html, "Serial #:"),
    class_type: extractField(html, "Class\\/Type Code:"),
    origin: extractField(html, "Origin Code:"),
    brand_name: extractField(html, "Brand Name:"),
    fanciful_name: extractField(html, "Fanciful Name:"),
    type_of_application: extractField(html, "Type of Application:"),
    for_sale_in: extractField(html, "For Sale In:"),
    total_bottle_capacity: extractField(html, "Total Bottle Capacity:"),
    wine_vintage: extractField(html, "Wine Vintage:"),
    formula: extractField(html, "Formula\\s*:"),
    approval_date: extractField(html, "Approval Date:"),
    qualifications: extractQualifications(html),
    plant_principal: extractPlantPrincipal(html),
    plant_other: extractField(
      html,
      "Plant Registry\\/Basic Permit\\/Brewers No \\(Other\\):",
    ),
    ...((c) => ({
      contact_name: c.name,
      contact_phone: c.phone,
      contact_fax: c.fax,
    }))(extractContact(html)),
    images: [],
    fetched_at: new Date().toISOString(),
  };
}

// ---------- printable form (for label image attachments) ----------
//
// Public detail page is gated for image attachments; the printable form at
// `viewColaDetails.do?action=publicFormDisplay&...` exposes them as
// <img src="/colasonline/publicViewAttachment.do?filename=...&filetype=l">
// preceded by an "Image Type:" label and an "Actual Dimensions:" line.

const IMG_BLOCK_RE =
  /Image Type:\s*<\/p>\s*([\s\S]*?)<br>\s*Actual Dimensions:\s*([^<]*?)<br[\s\S]*?<img[^>]+src="(\/colasonline\/publicViewAttachment\.do\?[^"]+)"[^>]*(?:alt="([^"]*)")?/g;
const FALLBACK_IMG_RE =
  /<img[^>]+src="(\/colasonline\/publicViewAttachment\.do\?[^"]+)"[^>]*(?:alt="([^"]*)")?/g;

export function parsePrintableImages(html: string): LabelImage[] {
  const out: LabelImage[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(IMG_BLOCK_RE)) {
    const url = `${TTB_BASE.replace(/\/colasonline$/, "")}${m[3]}`;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({
      image_type: cleanText(m[1]) || null,
      dimensions: cleanText(m[2]) || null,
      url,
      alt: m[4] ? cleanText(m[4]) : null,
    });
  }
  // catch any attachments that don't sit inside the labelled block (rare)
  for (const m of html.matchAll(FALLBACK_IMG_RE)) {
    const url = `${TTB_BASE.replace(/\/colasonline$/, "")}${m[1]}`;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({
      image_type: null,
      dimensions: null,
      url,
      alt: m[2] ? cleanText(m[2]) : null,
    });
  }
  return out;
}
