# Development Guide

How to build, run, and test Bokuchi locally.

## Prerequisites

- Node.js 18+
- Rust (for Tauri)
- Platform-specific build tools:
  - **macOS**: Xcode Command Line Tools
  - **Windows**: Microsoft Visual Studio C++ Build Tools
  - **Linux**: Build essentials (gcc, make, etc.)

## Setup

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start development server:
   ```bash
   npm run tauri:dev
   ```

## npm Configuration

This repository commits a project-level `.npmrc` with supply-chain protections:

- `ignore-scripts=true` — npm does not run install scripts (`postinstall`, etc.)
  of dependencies. This protects against malicious packages. No current
  dependency requires install scripts. If you add a dependency that fails at
  runtime with a "bindings/binary not found" error, run its scripts explicitly:
  ```bash
  npm rebuild <package-name>
  ```
- `min-release-age=3` — `npm install` / `npm update` will not pick up package
  versions published less than 3 days ago, to avoid freshly compromised
  releases. Requires npm >= 11.10; older npm silently ignores it.
- `audit=true` — runs a security audit on install.

Please do not remove these settings. If a new dependency genuinely needs
install scripts, raise it in the PR so it can be allowed deliberately.

## Git Hooks

The repository ships a pre-commit hook in `.githooks/`. Enable it once per
clone:

```bash
npm run hooks:install   # sets core.hooksPath to .githooks for this clone
```

This is an explicit step because `ignore-scripts=true` (see above) also
prevents npm from running a `prepare` script on install.

The hook rejects a commit when a staged lockfile references anything other
than the official registries:

- `package-lock.json` — every `resolved` URL must be on
  `https://registry.npmjs.org/`
- `src-tauri/Cargo.lock` — every `source` must be the crates.io index

This matters if your npm is configured to use a mirror or proxy registry:
npm then writes that registry's URLs into the lockfile, which breaks
`npm ci` for everyone else. When the hook fires, rewrite the host of the
reported URLs to `https://registry.npmjs.org/` (the integrity hashes stay
valid), or redo the change with `--registry=https://registry.npmjs.org`.

The same check runs in CI (`registry-check.yml`), so the hook is optional —
it just tells you before you push. Run it by hand with
`npm run check:lockfile`.

## Commands

```bash
# Development
npm run tauri:dev      # Start desktop app (with lint + type-check)
npm run dev            # Vite dev server only

# Quality checks
npm run check          # Run both ESLint and TypeScript checks
npm run lint           # Run ESLint only
npm run type-check     # Run TypeScript type checking only

# Build
npm run build          # TypeScript + Vite build
npm run tauri:build    # Production native app build
```

## Testing

```bash
npm run test:all           # Run all tests (Rust + TypeScript)
npm run test:unit          # Run TypeScript unit tests (Vitest)
npm run test:rust          # Run Rust unit tests
npm run test:unit:coverage # Run TypeScript tests with coverage report
```

For details on test tiers, file locations, and CI configuration, see [TESTING.md](TESTING.md).

## Building for Production

```bash
# macOS (Universal - Apple Silicon + Intel)
npm run tauri:build -- --target universal-apple-darwin

# macOS (Native only)
npm run tauri:build

# Windows
npm run tauri:build -- --target x86_64-pc-windows-gnu

# Windows (ARM64, on a Windows machine; CI builds this on release)
npm run tauri:build -- --target aarch64-pc-windows-msvc --bundles nsis

# Linux
npm run tauri:build -- --target x86_64-unknown-linux-gnu
```

Build output locations:

- **macOS**: `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`
- **Windows**: `src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/`
- **Windows (ARM64)**: `src-tauri/target/aarch64-pc-windows-msvc/release/bundle/nsis/`
- **Linux**: `src-tauri/target/release/bundle/appimage/`

## Further Documentation

- [Testing Guide](TESTING.md) — Test architecture, running tests, CI
- [Menu System Guide](MENU_SYSTEM_GUIDE.md) — Menu architecture and customization
- [Security](SECURITY.md) — Security policy and reporting
- [Cross Compile Troubleshooting](CROSS_COMPILE_TROUBLESHOOTING.md)
- [macOS Notarization Guide](MACOS_NOTARIZATION_GUIDE.md)
- [Version Update Checklist](VERSION_UPDATE_CHECKLIST.md)
- [Monkey Test Case](MONKEY_TEST_CASE.md) — Manual UI integration test cases
