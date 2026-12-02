/**
 * ste_lint - run the deterministic ASD-STE100 linter.
 *
 * Wraps skills/asd-ste100/scripts/ste-lint.py, which ships in this package.
 * The asd-ste100 skill calls this tool for the mechanical pass, and keeps the
 * script as a fallback.
 * The script exits 1 when hard violations exceed the baseline.
 * That exit code is expected: stdout is parsed as JSON whatever the code.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isAbsolute, resolve } from "node:path";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

// Resolved next to this file, so the path holds inside the installed package.
export const LINT_SCRIPT = fileURLToPath(
	new URL("../../skills/asd-ste100/scripts/ste-lint.py", import.meta.url),
);

interface Violation {
	file?: string;
	line?: number;
	col?: number;
	rule?: string;
	message?: string;
	match?: string;
}

interface LintReport {
	violations?: Violation[];
	count?: number;
	hard_count?: number;
	baseline?: number;
	words?: number;
	per_100_words?: number;
}

interface RunResult {
	stdout: string;
	stderr: string;
	code: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function toViolation(value: unknown): Violation | undefined {
	if (!isRecord(value)) return undefined;
	const violation: Violation = {};
	if (typeof value.file === "string") violation.file = value.file;
	if (typeof value.rule === "string") violation.rule = value.rule;
	if (typeof value.message === "string") violation.message = value.message;
	if (typeof value.match === "string") violation.match = value.match;
	const line = toNumber(value.line);
	if (line !== undefined) violation.line = line;
	const col = toNumber(value.col);
	if (col !== undefined) violation.col = col;
	return violation;
}

/**
 * Read a linter report from stdout.
 *
 * Returns `undefined` unless stdout holds a JSON object. A non-object payload,
 * an unreadable payload and an empty string all count as no report. Known
 * fields are copied with a type check, so a caller never reads an unvalidated cast.
 */
export function parseReport(raw: string): LintReport | undefined {
	if (typeof raw !== "string") return undefined;
	const trimmed = raw.trim();
	if (trimmed.length === 0) return undefined;

	let parsed: unknown;
	try {
		parsed = JSON.parse(trimmed);
	} catch {
		return undefined;
	}
	if (!isRecord(parsed)) return undefined;

	const report: LintReport = {};
	if (Array.isArray(parsed.violations)) {
		report.violations = parsed.violations
			.map(toViolation)
			.filter((violation): violation is Violation => violation !== undefined);
	}
	const count = toNumber(parsed.count);
	if (count !== undefined) report.count = count;
	const hardCount = toNumber(parsed.hard_count);
	if (hardCount !== undefined) report.hard_count = hardCount;
	const baseline = toNumber(parsed.baseline);
	if (baseline !== undefined) report.baseline = baseline;
	const words = toNumber(parsed.words);
	if (words !== undefined) report.words = words;
	const rate = toNumber(parsed.per_100_words);
	if (rate !== undefined) report.per_100_words = rate;
	return report;
}

/**
 * Drop the argparse usage block from stderr.
 *
 * The linter prints a usage banner before its own error line. The banner hides
 * the cause, so keep only the message that names the problem.
 */
function summariseStderr(stderr: string): string {
	const kept: string[] = [];
	let inUsage = false;
	for (const line of stderr.split("\n")) {
		if (/^\s*usage:/i.test(line)) {
			inUsage = true;
			continue;
		}
		if (inUsage) {
			if (/^\s+\S/.test(line)) continue;
			inUsage = false;
		}
		kept.push(line);
	}
	return kept.join("\n").trim();
}

function isNonNegativeInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function runLint(args: string[], stdin: string | null, signal?: AbortSignal): Promise<RunResult> {
	return new Promise((settle, fail) => {
		const child = spawn("python3", [LINT_SCRIPT, ...args], {
			signal,
			stdio: ["pipe", "pipe", "pipe"],
		});

		let stdout = "";
		let stderr = "";
		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			stdout += chunk;
		});
		child.stderr.on("data", (chunk: string) => {
			stderr += chunk;
		});
		child.on("error", fail);
		child.on("close", (code) => settle({ stdout, stderr, code }));
		child.stdin.end(stdin ?? "");
	});
}

function violationLine(violation: Violation): string {
	const location = `${violation.file ?? "<stdin>"}:${violation.line ?? 0}:${violation.col ?? 0}`;
	const body = `${violation.rule ?? "unknown"} rule: ${violation.message ?? ""}`;
	const match = violation.match ? ` [${violation.match}]` : "";
	return `${location} ${body}${match}`;
}

function formatReport(report: LintReport): string {
	const violations = report.violations ?? [];
	const count = report.count ?? violations.length;
	const hard = report.hard_count ?? 0;
	const baseline = report.baseline ?? 0;
	const words = report.words ?? 0;
	const rate = report.per_100_words ?? 0;

	const lines = [`${count} violations (${hard} hard, baseline ${baseline}), ${words} words, ${rate} per 100 words`];
	for (const violation of violations) lines.push(violationLine(violation));
	return lines.join("\n");
}

export default function (pi: ExtensionAPI) {
	pi.registerTool(
		defineTool({
			name: "ste_lint",
			label: "STE Lint",
			description:
				"Check English text for ASD-STE100 Simplified Technical English violations: semicolons, " +
				"phrasal verbs, marketing adjectives, nominalizations, passive voice, compound tenses, " +
				"long sentences, synonym rotation and dangling conjunctions. " +
				"Pass `text` to lint a string, or `files` to lint Markdown or text files. " +
				"Returns a violation count, a word count and one line per violation as file:line:col rule: message [match].",
			parameters: Type.Object({
				text: Type.Optional(Type.String()),
				files: Type.Optional(Type.Array(Type.String())),
				baseline: Type.Optional(Type.Number()),
				disable: Type.Optional(Type.Array(Type.String())),
			}),
			annotations: { readOnlyHint: true },

			async execute(_toolCallId, params, signal, _onUpdate, ctx) {
				const hasText = typeof params.text === "string";
				const files = params.files ?? [];

				if (params.baseline !== undefined && !isNonNegativeInteger(params.baseline)) {
					return {
						content: [
							{
								type: "text",
								text: `ste_lint needs \`baseline\` to be a non-negative integer. Got ${String(params.baseline)}.`,
							},
						],
						details: { baseline: params.baseline },
						isError: true,
					};
				}

				if (!hasText && files.length === 0) {
					return {
						content: [
							{
								type: "text",
								text:
									"ste_lint needs input. Pass `text` to lint a string, or `files` to lint files. " +
									"Optional: `baseline` and `disable`.",
							},
						],
						details: {},
						isError: true,
					};
				}

				const args = ["--json"];
				if (params.baseline !== undefined) args.push("--baseline", String(params.baseline));
				if (params.disable && params.disable.length > 0) args.push("--disable", params.disable.join(","));

				let stdin: string | null = null;
				if (hasText) {
					stdin = params.text as string;
				} else {
					// A missing file makes the script print a traceback, so check the paths
					// first and name the file that is absent.
					for (const file of files) {
						const path = isAbsolute(file) ? file : resolve(ctx.cwd, file);
						if (!existsSync(path)) {
							return {
								content: [{ type: "text", text: `ste_lint cannot read ${path}: the file does not exist.` }],
								details: { missing: path },
								isError: true,
							};
						}
						args.push(path);
					}
				}

				let result: RunResult;
				try {
					result = await runLint(args, stdin, signal);
				} catch (error) {
					if (signal?.aborted) {
						return {
							content: [{ type: "text", text: "ste_lint was cancelled. Nothing was linted." }],
							details: { cancelled: true },
						};
					}
					return {
						content: [{ type: "text", text: `ste_lint could not run ${LINT_SCRIPT}: ${String(error)}` }],
						details: {},
						isError: true,
					};
				}

				if (signal?.aborted) {
					return {
						content: [{ type: "text", text: "ste_lint was cancelled. Nothing was linted." }],
						details: { cancelled: true },
					};
				}

				const report = parseReport(result.stdout);
				if (!report) {
					const detail = summariseStderr(result.stderr) || result.stdout.trim() || "no output";
					return {
						content: [
							{
								type: "text",
								text: `ste_lint got no JSON from ${LINT_SCRIPT} (exit ${result.code ?? "signal"}):\n${detail}`,
							},
						],
						details: {},
						isError: true,
					};
				}

				const body = formatReport(report);
				const note = hasText && files.length > 0 ? "\n`text` wins. `files` was ignored." : "";
				return {
					content: [{ type: "text", text: body + note }],
					details: {
						count: report.count ?? 0,
						hardCount: report.hard_count ?? 0,
						baseline: report.baseline ?? 0,
						words: report.words ?? 0,
						exitCode: result.code,
					},
				};
			},
		}),
	);
}
