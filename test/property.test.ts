import assert from "node:assert/strict";
import test from "node:test";
import * as fc from "fast-check";
import { parseReport } from "../extensions/ste-lint/index.ts";

test("parseReport returns undefined for non-object JSON values", () => {
	fc.assert(
		fc.property(
			fc.oneof(
				fc.string(),
				fc.integer(),
				fc.double({ noNaN: true, noDefaultInfinity: true }),
				fc.boolean(),
				fc.constant(null),
			),
			(value) => {
				assert.equal(parseReport(JSON.stringify(value)), undefined);
			},
		),
	);
});

test("parseReport copies numeric report fields", () => {
	fc.assert(
		fc.property(fc.string(), fc.nat(10000), fc.nat(100000), (detail, count, words) => {
			const report = parseReport(JSON.stringify({ detail, count, words }));
			assert.ok(report);
			assert.equal(report.count, count);
			assert.equal(report.words, words);
		}),
	);
});
