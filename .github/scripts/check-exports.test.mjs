import test from "node:test";
import assert from "node:assert/strict";
import { extractBarrelExports, compareExportPair, checkAllExports } from "./check-exports.mjs";

test("extractBarrelExports parses block, direct value/type declarations, namespace re-exports, and flags wildcards", () => {
  const { values, types, wildcards } = extractBarrelExports(`
    // export { Fake } from "./commented";
    export { Foo, Bar as Baz, type InlineType } from "./a";
    export type { Alpha, Beta as Gamma } from "./b";
    export const DirectConst = 1;
    export async function directFn() {}
    export class DirectClass {}
    export type DirectType = string;
    export interface DirectIface { a: number }
    export * as NsExport from "./ns";
    export { DefaultThing as default } from "./def";
    export * from "./wildcard";
  `);
  assert.deepEqual([...values].sort(), ["Baz", "DirectClass", "DirectConst", "Foo", "NsExport", "default", "directFn"]);
  assert.deepEqual([...types].sort(), ["Alpha", "DirectIface", "DirectType", "Gamma", "InlineType"]);
  assert.deepEqual(wildcards, ['"./wildcard"']);
});

test("compareExportPair catches unmirrored direct exports, wildcards, and stale allowlist entries", () => {
  const pair = {
    name: "test",
    allowReactOnlyValues: { StaleKey: "no longer differs" },
    allowVueOnlyValues: {},
    allowReactOnlyTypes: {},
    allowVueOnlyTypes: {},
  };
  const reactSrc = `
    export { Shared, StaleKey } from "./x";
    export const LeakConst = 1;
    export interface LeakIface {}
    export * from "./sneaky";
  `;
  const vueSrc = `export { Shared, StaleKey } from "./x";`;
  const { errors } = compareExportPair(pair, reactSrc, vueSrc);
  assert.equal(errors.length, 4);
  assert.ok(errors.some((e) => e.includes('bare "export * from')));
  assert.ok(errors.some((e) => e.includes('value "LeakConst"')));
  assert.ok(errors.some((e) => e.includes('type "LeakIface"')));
  assert.ok(errors.some((e) => e.includes('stale allowlist entry "StaleKey"')));
});

test("real repo React and Vue root and three barrels pass export parity", () => {
  const res = checkAllExports();
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
});
