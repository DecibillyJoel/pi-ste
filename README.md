# pi-ste

ASD-STE100 Simplified Technical English for [pi](https://pi.dev), as one package.
It ships the `asd-ste100` skill and the `ste_lint` tool together.

The skill teaches the model the writing rules. The tool runs the deterministic linter.
The skill calls the tool for the mechanical pass, so both arrive in one install.

## Install

```bash
pi install git:github.com/DecibillyJoel/pi-ste
```

`ste_lint` is a direct tool. It is declared to the model in every session.

## Tools

### `ste_lint`

Checks English text against nine ASD-STE100 rules: semicolons, phrasal verbs,
marketing adjectives, nominalizations, passive voice, compound tenses, long
sentences, synonym rotation and dangling conjunctions.

| Parameter | Type | Meaning |
|---|---|---|
| `text` | string | Lint a string through stdin. |
| `files` | string[] | Lint Markdown or text files, relative to the working directory. |
| `baseline` | number | Accept up to this many hard violations. |
| `disable` | string[] | Rule ids to skip. |

`text` wins when both `text` and `files` are given.
The result reports the violation count, the word count and one line per violation
as `file:line:col rule: message [match]`.

## Skill

`skills/asd-ste100` is the `asd-ste100` skill. It carries the rules reference,
the before-and-after examples and the linter script.

## Keeping the skill current

The skill is vendored, and a scheduled GitHub Action keeps it current. You never
manage the skill by hand.

- `.github/workflows/sync-upstream.yml` runs every Monday and on demand.
- It calls `scripts/sync-upstream.sh`. That script reads
  `danyuchn/asd-ste100-skill` at `master` HEAD, copies the skill files, and
  records the commit in `.upstream-commit`.
- `scripts/bump-version.mjs` then raises `package.json` version and prepends a
  `CHANGELOG.md` entry. The version follows upstream when upstream moves ahead.
  Otherwise it takes a patch bump. A strict increase is required, because pi
  only shows a changelog entry for a higher version.
- The workflow commits and pushes only when upstream moved. Otherwise it makes
  no change.

Run the same sync locally with `npm run sync-upstream`.

A direct npm dependency on the skill is not possible. npm refuses a `git`
dependency, and pi clones a git package without submodules. Vendoring plus a
scheduled sync is the only route that updates without your involvement.

## Layout

```
extensions/ste-lint/index.ts    the ste_lint tool
skills/asd-ste100/              the vendored skill
scripts/sync-upstream.sh        upstream sync
scripts/bump-version.mjs        version bump and changelog
test/ste-lint.test.ts           tool tests
.upstream-commit                upstream commit of the vendored skill
```

## Development

```bash
npm install
npm run typecheck
npm test
```

`npm test` needs `python3`, because the tool runs the Python linter.

## License

MIT. See `LICENSE`.
The skill under `skills/asd-ste100` is a copy of
[danyuchn/asd-ste100-skill](https://github.com/danyuchn/asd-ste100-skill) and
keeps its own MIT license and copyright.
