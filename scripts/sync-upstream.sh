#!/usr/bin/env bash
# Sync the vendored asd-ste100 skill from upstream.
#
# The skill is vendored because pi cannot depend on it directly: npm refuses
# git dependencies, and pi clones a git package without submodules. This script
# pulls upstream into skills/asd-ste100, records the upstream commit, and bumps
# the package version so pi shows a changelog entry after `pi update`.
#
# Usage: scripts/sync-upstream.sh [ref]      (default ref: master)
# It makes no change and commits nothing when upstream already matches.
set -euo pipefail

UPSTREAM="${UPSTREAM:-danyuchn/asd-ste100-skill}"
REF="${1:-master}"
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
DEST="$ROOT/skills/asd-ste100"
ITEMS="SKILL.md README.md LICENSE references examples scripts"

sha=$(git ls-remote "https://github.com/$UPSTREAM.git" "refs/heads/$REF" | cut -f1)
if [ -z "$sha" ]; then
	echo "sync-upstream: cannot resolve $UPSTREAM refs/heads/$REF" >&2
	exit 1
fi

current=$(cat "$ROOT/.upstream-commit" 2>/dev/null || true)
if [ "$sha" = "$current" ]; then
	echo "sync-upstream: already at $UPSTREAM@$sha, nothing to do"
	exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

curl -fsSL "https://codeload.github.com/$UPSTREAM/tar.gz/$sha" -o "$tmp/up.tgz"
tar xzf "$tmp/up.tgz" -C "$tmp"

src=$(find "$tmp" -maxdepth 1 -mindepth 1 -type d -name 'asd-ste100-skill-*' | head -1)
if [ -z "$src" ]; then
	echo "sync-upstream: unexpected tarball layout in $tmp" >&2
	exit 1
fi

rm -rf "$DEST"
mkdir -p "$DEST"
for item in $ITEMS; do
	if [ ! -e "$src/$item" ]; then
		echo "sync-upstream: upstream is missing $item" >&2
		exit 1
	fi
	cp -R "$src/$item" "$DEST/"
done

printf '%s\n' "$sha" >"$ROOT/.upstream-commit"

upstream_version=$(node -e '
const fs = require("fs");
const text = fs.readFileSync(process.argv[1], "utf8");
const block = text.match(/^---\n([\s\S]*?)\n---/);
const front = block ? block[1] : "";
const nested = front.match(/^\s+version:\s*(\S+)/m);
const top = front.match(/^version:\s*(\S+)/m);
const found = (nested && nested[1]) || (top && top[1]) || "";
process.stdout.write(found.replace(/["\x27]/g, ""));
' "$DEST/SKILL.md")

node "$ROOT/scripts/bump-version.mjs" "$ROOT" "$upstream_version" "$sha" "$(date -u +%F)"

echo "sync-upstream: synced $UPSTREAM@$sha (upstream version ${upstream_version:-unknown})"
