import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Symlink-safe direct-invocation check for ESM CLI scripts.
 * Node canonicalizes `import.meta.url` while preserving symlinks in `argv[1]`.
 */
export function isDirectRun(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return resolve(argv1) === fileURLToPath(metaUrl);
  }
}
