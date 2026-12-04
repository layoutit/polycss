/* Cached CSS color parsing helper for PolyCSS polygons.
 * Pure module — zero DOM dependencies.
 */
import { type ParsedColor, parsePureColor } from "./color";

export type { ParsedColor };

const colorCache = new Map<string, ParsedColor>();

export function parseColor(input: string): ParsedColor | null {
  if (!input) return null;
  const key = input.trim();
  const cached = colorCache.get(key);
  if (cached) return cached;

  const parsed = parsePureColor(key);
  if (parsed) {
    colorCache.set(key, parsed);
    return parsed;
  }

  return null;
}
