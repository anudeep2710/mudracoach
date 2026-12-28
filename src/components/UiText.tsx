import React from "react";
import { langTag } from "@/lib/format";
import { hasText, t, type UiKey } from "@/lib/uiText";

/** Words of the screen in the user's language, marked with that language for screen readers. English when not translated. */
export default function UiText({ k, code, n }: { k: UiKey; /** Language code such as "te-IN". */ code: string; n?: number }) {
  const translated = hasText(k, code);
  return (
    <span lang={translated ? langTag(code) : undefined} className={translated ? "native" : undefined}>
      {t(k, code, n)}
    </span>
  );
}
