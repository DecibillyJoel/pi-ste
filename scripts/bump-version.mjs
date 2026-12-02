// Bump the pi-ste package version after a skill sync and record the change.
//
// Usage: node scripts/bump-version.mjs <repo-root> <upstream-version> <upstream-sha> <date>
//
// The package version must strictly increase so pi shows a changelog entry.
// It follows the upstream version when upstream moves ahead, and takes a patch
// bump otherwise.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const [root, upstreamVersion, sha, date] = process.argv.slice(2);

if (!root || !sha || !date) {
	console.error("bump-version: need <repo-root> <upstream-version> <sha> <date>");
	process.exit(1);
}

function parts(version) {
	return version
		.replace(/^v/, "")
		.split(/[.+-]/)
		.slice(0, 3)
		.map((piece) => Number.parseInt(piece, 10) || 0);
}

function compare(left, right) {
	const a = parts(left);
	const b = parts(right);
	for (let index = 0; index < 3; index += 1) {
		const diff = (a[index] ?? 0) - (b[index] ?? 0);
		if (diff !== 0) return diff;
	}
	return 0;
}

function bumpPatch(version) {
	const next = parts(version);
	next[1] = next[1] ?? 0;
	next[2] = (next[2] ?? 0) + 1;
	return next.join(".");
}

const manifestPath = join(root, "package.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const current = manifest.version ?? "0.0.0";

const next =
	upstreamVersion && compare(upstreamVersion, current) > 0 ? upstreamVersion.replace(/^v/, "") : bumpPatch(current);

if (next === current) {
	console.error(`bump-version: refusing to write a duplicate version ${current}`);
	process.exit(1);
}

manifest.version = next;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

const changelogPath = join(root, "CHANGELOG.md");
const header = "# Changelog\n\n";
const upstreamNote = upstreamVersion ? ` (upstream ${upstreamVersion})` : "";
const entry = `## ${next} - ${date}\n\n- Sync \`danyuchn/asd-ste100-skill\` to \`${sha}\`${upstreamNote}.\n\n`;

let changelog = existsSync(changelogPath) ? readFileSync(changelogPath, "utf8") : header;
if (changelog.startsWith(header)) {
	changelog = header + entry + changelog.slice(header.length);
} else {
	changelog = header + entry + changelog;
}
writeFileSync(changelogPath, changelog);

console.log(`bump-version: ${current} -> ${next}`);
