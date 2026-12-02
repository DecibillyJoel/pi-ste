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
				}

				const args = ["--json"];
				if (typeof params.baseline === "number") args.push("--baseline", String(params.baseline));
				if (params.disable && params.disable.length > 0) args.push("--disable", params.disable.join(","));

				let stdin: string | null = null;
				if (hasText) {
					stdin = params.text as string;
				} else {
					for (const file of files) {
						args.push(isAbsolute(file) ? file : resolve(ctx.cwd, file));
					}
				}

				let result: RunResult;
				try {
					result = await runLint(args, stdin, signal);
				} catch (error) {
					return {
						content: [{ type: "text", text: `ste_lint could not run ${LINT_SCRIPT}: ${String(error)}` }],
						details: {},
						isError: true,
					};
				}

				let report: LintReport;
				try {
					report = JSON.parse(result.stdout) as LintReport;
				} catch {
					const detail = result.stderr.trim() || result.stdout.trim() || "no output";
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
