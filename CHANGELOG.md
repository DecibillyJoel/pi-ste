# Changelog

## 0.5.4 - 2026-12-20

- Sync `danyuchn/asd-ste100-skill` to `d0840dcf1696a499e86b80a1f49af674b53f419c` (upstream 0.4.1).

## 0.5.3 - 2026-12-19

- Sync `danyuchn/asd-ste100-skill` to `c2e068569684c6504d759b037529a4d08ae70888` (upstream 0.4.1).

## 0.5.2 - 2026-12-17

- Sync `danyuchn/asd-ste100-skill` to `3ff5599c02129656008d3775dbbb53dba60873f8` (upstream 0.4.1).

## 0.5.1 - 2026-12-04

- Sync `danyuchn/asd-ste100-skill` to `c5026c9e262e62bf8c500a46a195a92b2469765f` (upstream 0.4.1).

## 0.5.0 - 2026-12-02

- Declare a `pi` manifest for the extension and the skill.
- Validate the linter report before reading it. A payload that is not a JSON object is no longer cast.
- Reject a `baseline` that is not a non-negative integer before the linter runs.
- Report a cancelled run as cancelled, not as a failure.
- Summarise a linter error without the argparse usage banner.
- Check the files only when `text` is absent.

## 0.4.1 - 2026-11-30

- First release. Vendors `danyuchn/asd-ste100-skill` at `b390edb3521d` (upstream 0.4.1).
- Registers the `ste_lint` tool. The tool runs the vendored linter.
