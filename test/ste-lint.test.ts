import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import register, { LINT_SCRIPT, parseReport } from "../extensions/ste-lint/index.ts";

interface ToolResult {
	content: Array<{ type: string; text: string }>;
	details: Record<string, unknown>;
	isError?: boolean;
}

interface Tool {
	name: string;
	label: string;
	description: string;
	exposure?: string;
	annotations?: { readOnlyHint?: boolean };
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: AbortSignal | undefined,
		onUpdate: unknown,
		ctx: { cwd: string },
	) => Promise<ToolResult>;
}

function loadTool(): Tool {
	const tools: Tool[] = [];
	const host = {
		registerTool(tool: Tool) {
			tools.push(tool);
		},
	};
	register(host as never);
	assert.equal(tools.length, 1, "the extension registers exactly one tool");
	return tools[0] as Tool;
}

const tool = loadTool();
const ctx = { cwd: process.cwd() };
const signal = undefined;

function text(result: ToolResult): string {
	return result.content.map((part) => part.text).join("\n");
}

test("registers ste_lint as a direct, read-only tool", () => {
	assert.equal(tool.name, "ste_lint");
	assert.equal(tool.label, "STE Lint");
	assert.equal(tool.exposure, undefined, "a direct tool declares no exposure");
	assert.equal(tool.annotations?.readOnlyHint, true);
	assert.match(tool.description, /ASD-STE100/);
});

test("resolves the vendored linter inside the package", () => {
	assert.ok(
		LINT_SCRIPT.endsWith(join("skills", "asd-ste100", "scripts", "ste-lint.py")),
		`unexpected script path ${LINT_SCRIPT}`,
	);
	assert.ok(existsSync(LINT_SCRIPT), `missing vendored linter at ${LINT_SCRIPT}`);
});

test("reports a semicolon violation", async () => {
	const result = await tool.execute("call", { text: "This tool is fast; it is also very powerful." }, signal, {}, ctx);
	assert.notEqual(result.isError, true);
	assert.ok(Number(result.details.count) >= 1, "the semicolon counts as a violation");
	assert.equal(Number(result.details.hardCount), 1);
	assert.match(text(result), /semicolon/);
	assert.match(text(result), /violations/);
});

test("reports a clean text as zero violations", async () => {
	const result = await tool.execute("call", { text: "Open the valve. Close the valve." }, signal, {}, ctx);
	assert.notEqual(result.isError, true);
	assert.equal(Number(result.details.count), 0);
	assert.match(text(result), /^0 violations/);
});

test("lints a file relative to the working directory", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-ste-"));
	try {
		writeFileSync(join(dir, "sample.md"), "The pump is running; close the valve.\n");
		const result = await tool.execute("call", { files: ["sample.md"] }, signal, {}, { cwd: dir });
		assert.notEqual(result.isError, true);
		assert.ok(Number(result.details.count) >= 1);
		assert.match(text(result), /sample\.md/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("names a file that does not exist", async () => {
	const result = await tool.execute("call", { files: ["missing-file.md"] }, signal, {}, ctx);
	assert.equal(result.isError, true);
	assert.match(text(result), /does not exist/);
	assert.ok(String(result.details.missing).endsWith("missing-file.md"));
});

test("refuses a call with no input", async () => {
	const result = await tool.execute("call", {}, signal, {}, ctx);
	assert.equal(result.isError, true);
	assert.match(text(result), /needs input/);
});

test("ignores the files list when text is given", async () => {
	const result = await tool.execute(
		"call",
		{ text: "Open the valve.", files: ["missing-file.md"] },
		signal,
		{},
		ctx,
	);
	assert.notEqual(result.isError, true, "text wins, so a missing file must not fail the call");
	assert.equal(Number(result.details.count), 0);
	assert.match(text(result), /`text` wins/);
});

test("reports a cancelled run as cancelled", async () => {
	const controller = new AbortController();
	controller.abort();
	const result = await tool.execute("call", { text: "Open the valve." }, controller.signal, {}, ctx);
	assert.notEqual(result.isError, true, "a cancellation is not a tool fault");
	assert.match(text(result), /cancel/i);
});

test("rejects a baseline that is not a non-negative integer", async () => {
	const result = await tool.execute("call", { text: "Open the valve.", baseline: 1.5 }, signal, {}, ctx);
	assert.equal(result.isError, true);
	assert.match(text(result), /integer/);
	assert.doesNotMatch(text(result), /usage: ste-lint\.py/);
});

test("rejects a negative baseline", async () => {
	const result = await tool.execute("call", { text: "Open the valve.", baseline: -1 }, signal, {}, ctx);
	assert.equal(result.isError, true);
	assert.match(text(result), /integer/);
});

test("summarises a linter failure without the usage dump", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-ste-"));
	try {
		const result = await tool.execute("call", { files: [dir] }, signal, {}, ctx);
		assert.equal(result.isError, true);
		assert.match(text(result), /Is a directory/);
		assert.doesNotMatch(text(result), /usage: ste-lint\.py/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("accepts a report object and rejects anything else", () => {
	const report = parseReport('{"count":0,"hard_count":0,"words":6}');
	assert.ok(report, "a JSON object parses");
	assert.equal(report.count, 0);
	assert.equal(parseReport("null"), undefined, "a null payload is not a report");
	assert.equal(parseReport("[]"), undefined, "an array is not a report");
	assert.equal(parseReport("7"), undefined, "a number is not a report");
	assert.equal(parseReport("not json"), undefined);
	assert.equal(parseReport(""), undefined);
});

test("lets text win over files", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-ste-"));
	try {
		writeFileSync(join(dir, "sample.md"), "The pump is running; close the valve.\n");
		const result = await tool.execute(
			"call",
			{ text: "Open the valve.", files: ["sample.md"] },
			signal,
			{},
			{ cwd: dir },
		);
		assert.notEqual(result.isError, true);
		assert.equal(Number(result.details.count), 0, "the file content is ignored");
		assert.match(text(result), /`text` wins/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
