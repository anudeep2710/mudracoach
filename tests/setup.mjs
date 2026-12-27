// Lets Node run the app's TypeScript files directly: resolves "@/x" to src/x and adds the missing ".ts".
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const src = new URL("../src/", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    const target = specifier.startsWith("@/")
      ? src + specifier.slice(2)
      : specifier.startsWith(".") && context.parentURL?.startsWith(src)
        ? new URL(specifier, context.parentURL).href
        : null;
    if (target && !/\.[a-z]+$/.test(target) && existsSync(fileURLToPath(`${target}.ts`))) return next(`${target}.ts`, context);
    return next(target ?? specifier, context);
  },
});
