import type { PolyMorphMat4, PolyMorphVec3 } from "../types.js";

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PATH_SEGMENT = /^[a-z0-9][a-z0-9._-]*$/;

export class PolyMorphContractError extends TypeError {
  readonly code: string;
  readonly path: string;

  constructor(code: string, path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "PolyMorphContractError";
    this.code = code;
    this.path = path;
  }
}

export function fail(code: string, path: string, message: string): never {
  throw new PolyMorphContractError(code, path, message);
}

export function assertExactRecord(
  value: unknown,
  path: string,
  keys: readonly string[],
  onFail: (code: string, path: string, message: string) => never,
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    onFail("invalid-type", path, "expected an object");
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    onFail("invalid-keys", path, `expected exactly ${expected.join(", ")}`);
  }
  return value as Record<string, unknown>;
}

export function record(
  value: unknown,
  path: string,
  keys: readonly string[],
): Record<string, unknown> {
  return assertExactRecord(value, path, keys, fail);
}

export function array(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail("invalid-type", path, "expected an array");
  return value;
}

export function string(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("invalid-string", path, "expected a non-empty string");
  }
  return value;
}

export function number(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail("invalid-number", path, "expected a finite number");
  }
  return value;
}

export function integer(value: unknown, path: string, minimum = 0): number {
  const result = number(value, path);
  if (!Number.isSafeInteger(result) || result < minimum) {
    fail("invalid-integer", path, `expected an integer >= ${minimum}`);
  }
  return result;
}

export function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail("invalid-boolean", path, "expected a boolean");
  return value;
}

export function id(value: unknown, path: string): string {
  const result = string(value, path);
  if (!ID.test(result)) fail("invalid-id", path, "expected a normalized kebab-case id");
  return result;
}

export function uniqueIds(values: readonly string[], path: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) fail("duplicate-id", path, `duplicate id ${value}`);
    seen.add(value);
  }
}

export function vec3(value: unknown, path: string): PolyMorphVec3 {
  const values = array(value, path);
  if (values.length !== 3) fail("invalid-vector", path, "expected three components");
  return values.map((part, index) => number(part, `${path}[${index}]`)) as unknown as PolyMorphVec3;
}

export function mat4(value: unknown, path: string): PolyMorphMat4 {
  const values = array(value, path);
  if (values.length !== 16) fail("invalid-matrix", path, "expected sixteen components");
  return values.map((part, index) => number(part, `${path}[${index}]`)) as unknown as PolyMorphMat4;
}

export function normalizedPath(value: unknown, path: string): string {
  const result = string(value, path);
  if (result.split("/").some((part) => !PATH_SEGMENT.test(part))) {
    fail(
      "invalid-path",
      path,
      "expected lowercase URL-safe package path segments",
    );
  }
  return result;
}

export function indexInRange(value: unknown, path: string, length: number): number {
  const result = integer(value, path);
  if (result >= length) fail("out-of-range", path, `expected an index below ${length}`);
  return result;
}

export function isPolyMorphId(value: string): boolean {
  return ID.test(value);
}

export function isPolyMorphResourcePath(value: string): boolean {
  try {
    normalizedPath(value, "$");
    return true;
  } catch {
    return false;
  }
}
