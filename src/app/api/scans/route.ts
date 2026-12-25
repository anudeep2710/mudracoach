import { NextRequest, NextResponse } from "next/server";
import {
  asLanguage,
  asMode,
  asString,
  asStringArray,
  assertSameOrigin,
  assertWriteAllowed,
  handle,
  HttpError,
  parseLimit,
  readJsonBody,
  requireUser,
} from "@/lib/http";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXT_CHARS = 20000;

// GET /api/scans?limit=50 -> { scans }   (signed-in user's own scans only)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    const scans = await getRepository().listDocumentScans(user.id, parseLimit(req));
    return NextResponse.json({ scans });
  });
}

// POST /api/scans  { title, extractedText, docType?, redFlags?, guidance?, languageCode?, mode? }
// Caps: 64 KB body, 20,000 chars of text, 20 red flags / guidance items of 500 chars each.
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id);
    const body = await readJsonBody(req, MAX_BODY_BYTES);

    const title = asString(body.title, 200);
    if (!title) throw new HttpError(400, "title is required (1-200 characters).");

    const extractedText = asString(body.extractedText, MAX_TEXT_CHARS);
    if (!extractedText) {
      throw new HttpError(400, `extractedText is required (1-${MAX_TEXT_CHARS} characters).`);
    }

    const docType = body.docType === undefined ? "physio_note" : asString(body.docType, 40);
    if (!docType || !/^[a-z0-9_]+$/.test(docType)) {
      throw new HttpError(400, "docType must be lowercase letters, digits or underscores (max 40).");
    }

    const redFlags = body.redFlags === undefined ? [] : asStringArray(body.redFlags, 20, 500);
    if (!redFlags) throw new HttpError(400, "redFlags must be an array of up to 20 strings (max 500 chars each).");

    const guidance = body.guidance === undefined ? [] : asStringArray(body.guidance, 20, 500);
    if (!guidance) throw new HttpError(400, "guidance must be an array of up to 20 strings (max 500 chars each).");

    const scan = await getRepository().createDocumentScan(user.id, {
      docType,
      title,
      extractedText,
      redFlags,
      guidance,
      languageCode: asLanguage(body.languageCode, user.preferredLanguage),
      mode: asMode(body.mode),
    });
    return NextResponse.json({ scan }, { status: 201 });
  });
}
