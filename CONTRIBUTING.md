# Contributing

Use Node 22.22+ and run `npm ci --ignore-scripts`. Run `npm test` for the strict TypeScript build, CLI adapter tests and DOM tests. Run `npm run package` to create a pre-release VSIX. The minimatch override keeps the development packager on a patched version. The webview bundles Markdown and highlighting libraries. Review out/THIRD_PARTY_NOTICES.txt before packaging.

For manual testing, install the VSIX in a separate VS Code profile. Open a trusted test folder on a Linux host, check the folder filter, switch sessions while drafting and hide the sidebar during a running task. Test against a provider only with an account and budget you control. Keep logs, prompts, hostnames and credentials out of issues.

For releases, update the package version, lockfile and changelog together. Push a matching vX.Y.Z tag after CI passes. The release workflow builds a fresh VSIX and uploads it with a SHA-256 checksum to a GitHub prerelease. Marketplace and Open VSX distribution are separate. Confirm publisher ownership before submitting and never commit access tokens.

For optional visual regression tests, build the project and make playwright-core available to Node. Run `CHROME_BIN=/path/to/chrome node tests/contrast.mjs`. Set SCREENSHOTS to an existing directory to export synthetic previews. The test checks computed text contrast on five views in four theme families and checks viewport overflow at four widths.
