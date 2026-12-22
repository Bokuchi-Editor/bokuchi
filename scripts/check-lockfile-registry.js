#!/usr/bin/env node
// Verifies that committed lockfiles only reference the official public
// registries:
//   - package-lock.json : every `resolved` URL is on registry.npmjs.org
//   - src-tauri/Cargo.lock : every `source` is the crates.io index
//
// Background: a local proxy registry silently rewrites `resolved` URLs on
// `npm install` / `npm update`, which breaks `npm ci` for everyone else
// (issue #512, KNOWLEDGE.md B-12).
//
// This is the single source of truth for the rule. It is used by:
//   - .githooks/pre-commit                 (`--staged`: blocks the commit)
//   - .github/workflows/registry-check.yml (working tree: blocks the PR)
//
// Usage:
//   node scripts/check-lockfile-registry.js            # check files on disk
//   node scripts/check-lockfile-registry.js --staged   # check staged content,
//                                                      # only for staged lockfiles

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const NPM_REGISTRY_PREFIX = 'https://registry.npmjs.org/';
const CRATES_IO_SOURCE = 'registry+https://github.com/rust-lang/crates.io-index';

const RESOLVED_RE = /"resolved":\s*"([^"]*)"/;
const CARGO_SOURCE_RE = /^source = "([^"]*)"\s*$/;

/**
 * Each target returns the offending lines of a lockfile as
 * `{ line, text }` (1-based line numbers).
 */
const TARGETS = [
  {
    path: 'package-lock.json',
    expected: `resolved URLs on ${NPM_REGISTRY_PREFIX}`,
    fix:
      'Rewrite the host of the offending URLs to https://registry.npmjs.org/ ' +
      '(the integrity hashes stay valid), or redo the change with ' +
      '`--registry=https://registry.npmjs.org`.',
    findViolations(content) {
      return collect(content, (text) => {
        const match = RESOLVED_RE.exec(text);
        return match !== null && !match[1].startsWith(NPM_REGISTRY_PREFIX);
      });
    },
  },
  {
    path: 'src-tauri/Cargo.lock',
    expected: `crate sources equal to ${CRATES_IO_SOURCE}`,
    fix: 'Re-resolve the offending crates against crates.io.',
    findViolations(content) {
      return collect(content, (text) => {
        if (!text.startsWith('source = ')) return false;
        const match = CARGO_SOURCE_RE.exec(text);
        return match === null || match[1] !== CRATES_IO_SOURCE;
      });
    },
  },
];

function collect(content, isViolation) {
  const violations = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].replace(/\r$/, '');
    if (isViolation(text)) violations.push({ line: i + 1, text: text.trim() });
  }
  return violations;
}

function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
}

/** Paths that are added/copied/modified/renamed in the index. */
function stagedPaths() {
  return new Set(
    git(['diff', '--cached', '--name-only', '--diff-filter=ACMR'])
      .split('\n')
      .filter(Boolean),
  );
}

function main() {
  const staged = process.argv.includes('--staged');
  const inCi = process.env.GITHUB_ACTIONS === 'true';
  const stagedSet = staged ? stagedPaths() : null;

  let failed = false;
  for (const target of TARGETS) {
    // In hook mode, only look at lockfiles that are part of this commit, so
    // an already-broken lockfile does not block unrelated commits.
    if (stagedSet !== null && !stagedSet.has(target.path)) continue;

    let content;
    try {
      content = staged
        ? git(['show', `:${target.path}`])
        : readFileSync(target.path, 'utf8');
    } catch (error) {
      console.error(`ERROR: could not read ${target.path}: ${error.message}`);
      failed = true;
      continue;
    }

    const violations = target.findViolations(content);
    if (violations.length === 0) {
      console.log(`OK: ${target.path} (${target.expected})`);
      continue;
    }

    failed = true;
    if (inCi) {
      console.log(
        `::error file=${target.path}::${violations.length} entr${violations.length === 1 ? 'y does' : 'ies do'} not point to the official registry`,
      );
    }
    console.error(
      `ERROR: ${target.path}: ${violations.length} entr${violations.length === 1 ? 'y does' : 'ies do'} not point to the official registry`,
    );
    for (const { line, text } of violations) {
      console.error(`  ${target.path}:${line}: ${text}`);
    }
    console.error(`  Fix: ${target.fix}`);
  }

  if (failed) {
    if (staged) {
      console.error('');
      console.error('Commit blocked by .githooks/pre-commit (see docs/DEVELOPMENT.md, "Git Hooks").');
    }
    process.exit(1);
  }
}

main();
