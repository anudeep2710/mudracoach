import { NextRequest, NextResponse } from "next/server";
import {
  asLanguage,
  asMode,
  asString,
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

const MAX_BODY_BYTES = 32 * 1024;
const MAX_TEXT_CHARS = 5000;

function optionalText(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  const text = asString(value, MAX_TEXT_CHARS);
  if (text === null) throw new HttpError(400, `${field} must be a string of at most ${MAX_TEXT_CHARS} characters.`);
  return text;
}

// GET /api/logs?limit=50 -> { logs }   (signed-in user's own logs only)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    const logs = await getRepository().listVoiceLogs(user.id, parseLimit(req));
    return NextResponse.json({ logs });
  });
}

// POST /api/logs  { cleanText, logType?, rawTranscript?, coachReply?, languageCode?, mode? }
// Caps: 32 KB body, 5,000 chars per text field.
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id);
    const body = await readJsonBody(req, MAX_BODY_BYTES);

    const cleanText = asString(body.cleanText, MAX_TEXT_CHARS);
    if (!cleanText) throw new HttpError(400, `cleanText is required (1-${MAX_TEXT_CHARS} characters).`);

    const logType = body.logType === undefined ? "dictate" : asString(body.logType, 40);
    if (!logType || !/^[a-z0-9_]+$/.test(logType)) {
      throw new HttpError(400, "logType must be lowercase letters, digits or underscores (max 40).");
    }

    const log = await getRepository().createVoiceLog(user.id, {
      logType,
      rawTranscript: optionalText(body.rawTranscript, "rawTranscript"),
      cleanText,
      coachReply: optionalText(body.coachReply, "coachReply"),
      languageCode: asLanguage(body.languageCode, user.preferredLanguage),
      mode: asMode(body.mode),
    });
    return NextResponse.json({ log }, { status: 201 });
  });
}
