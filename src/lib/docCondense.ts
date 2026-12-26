// Shrinks the text read from a scanned document to the lines that matter for coaching.
//
// A lab report is mostly repetition: the lab's name and address on every page, page numbers,
// disclaimers and signatures. The coach reads only a few thousand characters of a scan, so a
// plain "first N characters" cut hands it the letterhead and drops the results on later pages.
//
// Two steps, both pure and rule-based (no AI call, same answer every time, safe on client and server):
//   cleanDocumentText    - drops repeated lines and boilerplate, keeps the order
//   condenseDocumentText - cleans, then if the text is still over budget keeps the most useful lines first
//
// This selects lines; it never rewrites or interprets them.
//
// extractDocumentText turns a Sarvam Document AI result into plain text first.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

/**
 * Document AI returns a table as HTML with every cell on its own line. Read that way, a result is
 * split from its test name. This puts each table row on one line: "Vitamin D | 13.8 | ng/mL | 30 - 100".
 * Text that is not an HTML table is returned unchanged.
 */
export function tableToRows(text: string): string {
  if (!/<tr[\s>]/i.test(text)) return text;
  const rows: string[] = [];
  for (const row of text.match(/<tr[\s>][\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (row.match(/<t[dh][\s>][\s\S]*?<\/t[dh]>/gi) ?? [])
      .map((cell) => decodeEntities(cell.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (cells.length > 0) rows.push(cells.join(" | "));
  }
  return rows.length > 0 ? rows.join("\n") : text;
}

/** Blocks that are page furniture rather than content: running headers and footers, letterhead, logos. */
const PAGE_FURNITURE = new Set(["header", "footer", "contact-info", "image"]);

interface ExtractOptions {
  /** Leave out running headers, footers, contact blocks and images. Used when a document is too long to keep whole. */
  skipPageFurniture?: boolean;
}

/** Text of one page's blocks, in reading order when the blocks carry one. */
function blockText(blocks: unknown[], options: ExtractOptions): string {
  const order = (b: unknown) => (isRecord(b) && typeof b.reading_order === "number" ? b.reading_order : Number.MAX_SAFE_INTEGER);
  return [...blocks]
    .sort((x, y) => order(x) - order(y))
    .map((b) => {
      if (!isRecord(b)) return "";
      if (options.skipPageFurniture && typeof b.layout_tag === "string" && PAGE_FURNITURE.has(b.layout_tag)) return "";
      const text =
        typeof b.text === "string" ? b.text : typeof b.content === "string" ? b.content : typeof b.markdown === "string" ? b.markdown : "";
      return tableToRows(text).trim();
    })
    .filter(Boolean)
    .join("\n");
}

function pagesText(pages: unknown[], options: ExtractOptions): string {
  return pages
    .map((p) => {
      if (!isRecord(p)) return "";
      if (typeof p.markdown === "string") return p.markdown.trim();
      if (typeof p.text === "string") return p.text.trim();
      return Array.isArray(p.blocks) ? blockText(p.blocks as unknown[], options) : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Pulls human-readable text out of a Document AI result. Returns "" when no text is found (never raw JSON).
 * The live API answers `{ documents: [{ pages: [{ blocks: [{ text, layout_tag, reading_order }] }] }] }`;
 * the flatter shapes (top-level markdown / text / pages / blocks) are still accepted.
 */
export function extractDocumentText(result: unknown, options: ExtractOptions = {}): string {
  if (typeof result === "string") return result;
  if (!isRecord(result)) return "";
  if (typeof result.markdown === "string") return result.markdown;
  if (typeof result.text === "string") return result.text;
  if (Array.isArray(result.documents)) {
    const fromDocuments = (result.documents as unknown[])
      .map((d) => extractDocumentText(d, options).trim())
      .filter(Boolean)
      .join("\n\n");
    if (fromDocuments) return fromDocuments;
  }
  if (Array.isArray(result.pages)) return pagesText(result.pages as unknown[], options);
  if (Array.isArray(result.blocks)) return blockText(result.blocks as unknown[], options);
  return "";
}

/** Lines that carry nothing a coach can use: letterhead, contact details, page furniture, legal notes. */
const BOILERPLATE: RegExp[] = [
  /\bpage\s*(no\.?\s*)?\d+\s*(of|\/)\s*\d+\b/i,
  /^\s*page\s*\d+\s*$/i,
  /\b(end of (the )?report|report (ends|end) here)\b/i,
  /\b(https?:\/\/|www\.)\S+/i,
  /\b[\w.+-]+@[\w-]+\.[\w.]+\b/,
  /\b(customer care|toll[- ]?free|helpline|call us|contact us|for (any )?queries|feedback)\b/i,
  /\b(registered|regd\.?|corporate|head) office\b/i,
  /\b(cin|gstin|pan)\s*(no\.?)?\s*[:\-]/i,
  /\b(nabl|cap accredited|iso\s*\d{4,5}|accredit(ed|ation))\b/i,
  /\b(terms (and|&) conditions|disclaimer|medico[- ]?legal|not valid for|for (your )?reference only)\b/i,
  /\b(clinical(ly)? correlat|correlate clinically|kindly correlate|interpret(ed)? (by|with) (a |your )?(doctor|physician|clinician))/i,
  /\b(this (is|report) (is )?(a |an )?(computer|electronically|digitally)[- ]?(generated|signed|verified))\b/i,
  /\b(authori[sz]ed signatory|signature|verified by|checked by|approved by|lab(oratory)? (director|in[- ]?charge)|consultant patholog|pathologist)\b/i,
  /\b(bar ?code|qr code|scan (the|this) (qr|code))\b/i,
  // Who and when: identifiers and timestamps are not coaching input, and are better left out of an AI prompt.
  /\b(patient|pt\.?)\s*(name|id|no\.?)\b/i,
  /^\s*(name|address|mobile|phone|tel|contact|email|dob|date of birth|age\s*\/?\s*(sex|gender)|gender|sex)\s*[:\-]/i,
  /^\s*(mr|mrs|ms|miss|shri|smt)\.?\s+[a-z]/i,
  /(?:\+91[\s-]?)?[6-9]\d{9}\b/,
  /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/, // Aadhaar / ABHA-style 12-digit identifier
  /\b(abha|aadhaar|aadhar)\b/i,
  /\b(lab|sample|specimen|visit|bill|invoice|registration|reg\.?|uhid|mrn|barcode|accession|order)\s*(id|no\.?|number|#)\s*[:\-]/i,
  /\b(collected|received|reported|registered|printed|generated|released)\s*(on|at|date|time)?\s*[:\-]/i,
  /\b(referred|ref\.?)\s*(by|doctor|dr\.?)\b/i,
  /\b(sample|specimen) (type|collected at|collection)\b/i,
];

/** A measured value: a number followed by a unit, or a reference range. */
const UNIT =
  /\d\s*(%|mg\/?d?l|g\/?d?l|ng\/?m?l|pg\/?m?l|µg|ug|mcg|µ?iu\/?m?l|m?iu\/?l|u\/?l|mmol\/?l|µmol\/?l|meq\/?l|mm\/?hr|mmhg|fl\b|pg\b|\/cumm|\/µl|\/ul|x\s*10|10\^|lakhs?|cells|million|thousand|kcal|cal\b|kg\b|g\b|mg\b|cm\b|bpm|°|degrees?|reps?|sets?|weeks?|days?|min(ute)?s?\b|sec(ond)?s?\b)/i;
const RANGE = /\d\s*(-|–|—|to)\s*\d|[<>≤≥]\s*=?\s*\d/;
/** Words that mark a result as needing attention, or an instruction a coach must respect. */
const FLAG =
  /\b(high|low|abnormal|deficien(t|cy)|insufficien(t|cy)|borderline|elevated|raised|reduced|critical|positive|pre[- ]?diabet\w*|diabet\w*|an[ae]mi\w*|avoid|do not|don't|no (deep|heavy|jumping|running|lifting)|restrict\w*|contraindicat\w*|pain|strain|sprain|tear|injur\w*|fracture|surgery|post[- ]?op\w*|rehab\w*|allowed|recommended|advis\w*)\b|\((h|l)\)|\b(h|l)\s*$|[↑↓*]\s*$/i;

/** Strips table and markdown markup so a table row reads as plain "name value unit range". */
function plainLine(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ") // html tags from table output
    .replace(/&nbsp;/gi, " ")
    .replace(/^\s*[#>]+\s*/, "") // headings, quotes
    .replace(/[*_`]{1,3}/g, "") // emphasis
    .replace(/\s*\|\s*/g, " | ") // keep cell borders: they show which value belongs to which test
    .replace(/\s+/g, " ")
    .replace(/^(\| )+|( \|)+$/g, "") // but not the outer edges of a markdown table row
    .trim();
}

function isBoilerplate(line: string): boolean {
  if (!/[\p{L}\p{N}]/u.test(line)) return true; // rules, table separators, stray punctuation
  return BOILERPLATE.some((pattern) => pattern.test(line));
}

/** Category names used in reference legends. Two or more on one line means the line is a legend. */
const CATEGORY = /\b(normal|high|low|borderline|desirable|optimal|deficien\w*|insufficien\w*|sufficien\w*|toxic\w*|pre[- ]?diabet\w*|diabet\w*)\b/gi;

// A result row or an instruction is short. A long paragraph that happens to say "high" or "low" is
// usually an explanation of the test, so it must not push real results out of the budget.
const MAX_RESULT_LINE_CHARS = 200;

/** 0 = flagged result or instruction, 1 = measured result, 2 = other text (headings, notes, long prose). */
function priority(line: string): 0 | 1 | 2 {
  if (line.length > MAX_RESULT_LINE_CHARS) return 2;
  // "Desirable <200 | Borderline high 200-239 | High >240" is the legend printed under a test, not a result.
  if ((line.match(CATEGORY) ?? []).length >= 2) return 2;
  const measured = /\p{L}/u.test(line) && /\d/.test(line) && (UNIT.test(line) || RANGE.test(line));
  if (FLAG.test(line)) return 0;
  return measured ? 1 : 2;
}

function scrubPiiCells(line: string): string {
  if (!line.includes(" | ")) return line;
  const kept = line
    .split(" | ")
    .map((cell) => cell.trim())
    .filter((cell) => cell && !BOILERPLATE.some((pattern) => pattern.test(cell)));
  return kept.join(" | ");
}

function cleanLines(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = scrubPiiCells(plainLine(raw));
    if (!line || isBoilerplate(line)) continue;
    // Letterhead and column headings repeat on every page: keep the first copy only.
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

/** Drops repeated lines and boilerplate. Keeps every remaining line, in order. */
export function cleanDocumentText(text: string): string {
  return cleanLines(text).join("\n");
}

/**
 * The most useful part of a document that fits in `maxChars`.
 * If the cleaned text already fits it is returned whole. Otherwise lines are chosen in this order:
 * flagged results and instructions, then other measured results, then everything else. The chosen
 * lines are returned in their original order, so the text still reads top to bottom.
 */
export function condenseDocumentText(text: string, maxChars: number): string {
  const lines = cleanLines(text);
  const whole = lines.join("\n");
  if (whole.length <= maxChars) return whole;

  const keep = new Array<boolean>(lines.length).fill(false);
  let used = 0;
  for (const level of [0, 1, 2] as const) {
    for (let i = 0; i < lines.length; i++) {
      if (keep[i] || priority(lines[i]) !== level) continue;
      const cost = lines[i].length + 1;
      if (used + cost > maxChars) continue; // a shorter line further on may still fit
      keep[i] = true;
      used += cost;
    }
  }
  return lines.filter((_, i) => keep[i]).join("\n");
}
