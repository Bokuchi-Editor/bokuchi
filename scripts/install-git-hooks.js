#!/usr/bin/env node
// Points this clone's `core.hooksPath` at the tracked `.githooks/` directory.
//
// Run once per clone: `npm run hooks:install`.
// It is an explicit step (not a `prepare` script) because the project
// `.npmrc` sets `ignore-scripts=true`, which also skips lifecycle scripts of
// this package on `npm install`.

import { execFileSync } from 'node:child_process';

const HOOKS_DIR = '.githooks';

function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function currentHooksPath() {
  try {
    return git(['config', '--local', '--get', 'core.hooksPath']);
  } catch {
    // Exit code 1 = not set.
    return '';
  }
}

try {
  git(['rev-parse', '--is-inside-work-tree']);
} catch {
  console.error('Not inside a git work tree; nothing to do.');
  process.exit(1);
}

const current = currentHooksPath();
if (current === HOOKS_DIR) {
  console.log(`Git hooks already enabled (core.hooksPath = ${HOOKS_DIR}).`);
} else if (current !== '') {
  console.error(
    `core.hooksPath is already set to "${current}"; leaving it untouched.\n` +
      `To use the project hooks, run: git config --local core.hooksPath ${HOOKS_DIR}`,
  );
  process.exit(1);
} else {
  git(['config', '--local', 'core.hooksPath', HOOKS_DIR]);
  console.log(`Git hooks enabled (core.hooksPath = ${HOOKS_DIR}).`);
}
