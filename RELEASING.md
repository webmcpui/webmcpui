# Releasing webmcpui

How to cut a coordinated release of the five packages:

| Package | npm | JSR | Notes |
|---|---|---|---|
| `@webmcpui/webmcp` | ✅ | ✅ | Lit-free imperative exposure layer (core depends on it) |
| `@webmcpui/core` | ✅ | ✅ | the custom elements |
| `@webmcpui/tokens` | ✅ | — | CSS custom properties (can't live on JSR) |
| `@webmcpui/react` | ✅ | — | typed React wrappers over core |
| `@webmcpui/vue` | ✅ | — | typed Vue wrappers over core |

The docs site (`@webmcpui/web`) deploys separately on push to `main`.

**Publishing is tokenless.** `.github/workflows/release.yml` publishes via OIDC
trusted publishing (npm, with provenance) and JSR (linked repo), triggered by
**publishing a GitHub Release**. No long-lived tokens are stored anywhere. Each
publish step is idempotent (`npm view @pkg@$VER` → skip if already up).

**Versioning is Changesets.** All packages bump together to keep the wave
coherent. react/vue peer-depend on core — see the ⚠️ major-bump gotcha in step 2.

---

## 1 · Before the release (on a feature branch; leave `main` clean)

- [ ] Feature/fix work committed and green.
- [ ] **Docs updated for anything new:**
  - [ ] Site: `apps/web/content/docs/**`, the homepage (`app/pages/index.vue`), and the Introduction (`content/docs/index.md`). **When adding elements, update the element lists in BOTH the homepage and the Introduction; when adding a package, make sure the homepage + Introduction name it.**
  - [ ] ⚠️ **Package READMEs — all five that ship:** `packages/webmcp/README.md`, `packages/core/README.md`, `packages/tokens/README.md`, `packages/react/README.md`, `packages/vue/README.md`. These are what npm shows, and **npm only refreshes them on republish**, so they must be current *before* you tag. The core README enumerates every element — keep that list and the API examples in sync with what actually ships.
  - `llms.txt` / `llms-full.txt` regenerate at build (`apps/web/scripts/gen-llms.mjs`) — no manual step.
- [ ] **Review:** run `/code-review` (or the `code-review` workflow) on `main..HEAD`. Fix real findings; add regression tests.
- [ ] **Green gates:**
  - [ ] `pnpm build` (repo root — builds all packages)
  - [ ] `pnpm test` (from `packages/core`)
  - [ ] Typecheck **each package that changed**: `packages/core`, `packages/react`, `packages/vue` (`pnpm typecheck` / `npx tsc --noEmit`).
  - [ ] `npx jsr publish --dry-run --allow-slow-types` (from `packages/core`), and plain `npx jsr publish --dry-run` (from `packages/webmcp` — it has fast types; keep it that way)

## 2 · Version bump

- [ ] Add a changeset: `pnpm changeset` — `minor` for features, `patch` for fixes/docs. Select **every** package that changed.
- [ ] `pnpm version-packages` — bumps `package.json`s, writes CHANGELOGs, consumes the changeset.
- [ ] ⚠️ **Verify react/vue did NOT jump a major.** They peer-depend on core, and Changesets by default treats a peer-dependent as needing a **major** bump when the dependency bumps (this once shoved react/vue to `1.0.0`). Guard is `___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH.onlyUpdatePeerDependentsWhenOutOfRange: true` in `.changeset/config.json` — keep it. After `version-packages`, **eyeball all four `package.json` versions**; if react/vue over-bumped, reset them by hand and delete any spurious CHANGELOG entries.
- [ ] ⚠️ **Sync BOTH `jsr.json` `version`s by hand** — `packages/webmcp/jsr.json` and `packages/core/jsr.json` — to match their `package.json`s, and bump the `@webmcpui/webmcp` dependency range in `packages/core/jsr.json` if webmcp bumped. Changesets does **not** touch `jsr.json`, and `jsr publish` uses it — if it lags, JSR publishes the wrong (or an already-taken) version.
- [ ] ⚠️ **Internal dependencies must be real ranges, never `workspace:`.** The workflow publishes with `npm publish`, which ships `package.json` verbatim — a `workspace:^` in `dependencies` goes to the registry as-is and breaks `npm install` for consumers (core → `@webmcpui/webmcp` is the one that matters). pnpm still links the local package (`link-workspace-packages=true` in `.npmrc`) and `changeset version` bumps the range on each release. `workspace:*` in `devDependencies` is harmless. Check before tagging: `cd packages/core && npm pack --dry-run --json | jq '.[0]'` — or pack it and read `package/package.json` from the tarball.
- [ ] Commit the bump.

## 3 · Ship

- [ ] Push the branch, open a PR, merge to `main`. *(Merging to `main` auto-deploys the docs site via Cloudflare Pages.)*
- [ ] **First-ever publish of a NEW package?** Do the one-time bootstrap FIRST — see the gotcha below — before tagging. (Already-published packages need nothing here.)
- [ ] **First CI publish of a package that was bootstrapped by hand?** Confirm its Trusted Publisher exists on npm *and* has **"Allow `npm publish`"** ticked. A publisher that only allows `npm stage publish` leaves the version staged, not released. The symptom of a missing publisher is `npm error 404 … PUT https://registry.npmjs.org/@webmcpui%2f<pkg>` from CI: npm masks "no write permission" as 404. (webmcp hit this at 0.5.0: it had been published manually as `1.0.0-beta.1` and never configured.)
- [ ] `gh release create vX.Y.Z --target main` with notes. This fires `release.yml` → publishes webmcp + core + tokens + react + vue to npm (provenanced) + webmcp + core to JSR. Idempotent (skips versions already on a registry). A Claude cloud session cannot create GitHub Releases; it can dispatch the workflow by hand (`gh api -X POST repos/webmcpui/webmcpui/actions/workflows/release.yml/dispatches -f ref=main`), after which a maintainer tags/creates the release — or the maintainer creates the release and that fires the same run.
- [ ] Watch it: `gh run watch $(gh run list --workflow=release.yml --limit 1 --json databaseId --jq '.[0].databaseId') --exit-status`.

## 4 · Verify after publish

- [ ] npm: `npm view @webmcpui/<pkg> version` == new version for **all five** (`webmcp`, `core`, `tokens`, `react`, `vue`).
  - ⚠️ `npm view` can 404 a just-published version for a few minutes — that's registry lag, **not** a failed publish (0.5.0 took ~2 minutes to replicate). Confirm on the npm web UI, or note that a retry `npm publish` returns E403 "cannot publish over previously published version" (which proves it's there).
- [ ] Fresh install from the registry in an empty directory: `npm install @webmcpui/core@<ver> @webmcpui/react@<ver> @webmcpui/vue@<ver> @webmcpui/tokens@<ver>` resolves `@webmcpui/webmcp` to the new version. This is the check that catches a shipped `workspace:` range.
- [ ] Provenance: `npm view @webmcpui/core dist.attestations.provenance` present (same for tokens/react/vue **if** they published via CI — a manually bootstrapped first release has none; that's expected).
- [ ] JSR: `curl -sf https://jsr.io/@webmcpui/core/<ver>_meta.json` → 200 (same for `@webmcpui/webmcp/<its ver>`).
- [ ] CDN: `curl -sf https://cdn.jsdelivr.net/npm/@webmcpui/core@<ver>/dist/webmcpui.global.js` and `.../@webmcpui/tokens@<ver>/dist/css/tokens.css` → 200. jsDelivr can lag a couple minutes.
- [ ] Site: `webmcpui.com` up, new docs pages resolve, `/llms.txt` is current.
- [ ] npm README sanity: `npm view @webmcpui/core@<ver> readme` shows the update (and that it lists any new elements).
- [ ] `git checkout main && git pull`.

---

## Gotchas (learned the hard way)

- ⚠️ **Package READMEs only reach npm on republish** — update them *before* the release, never after (step 1). The core README enumerates every element; it has shipped stale twice (v0.2.1 was a docs-only patch because the core README described Phase 1 only; v0.3.0 shipped missing the 7 W1 elements + no react/vue mention). Treat the element list as a release-gate item.
- ⚠️ **react/vue can silently major-bump.** Peer-dependent-on-core → Changesets defaults to a major bump. Keep `onlyUpdatePeerDependentsWhenOutOfRange: true` and verify versions after `version-packages` (step 2).
- ⚠️ **`jsr.json` version is not bumped by Changesets** — sync it manually every release (step 2).
- ⚠️ **`.changeset/config.json` `ignore` must list only packages that exist.** A stale entry (a never-created `@webmcpui/docs`) makes `changeset version` throw a `ValidationError` and blocks every release. Current ignore: the example apps + `@webmcpui/web`.
- ⚠️ **`npm publish`, not `pnpm publish`, in `release.yml`.** A detour through `pnpm publish` (to rewrite `workspace:` ranges) was tried at 0.5.0 and reverted the same day: it changed the auth path on the one package that had no Trusted Publisher and made the failure harder to read. Keep internal deps as real ranges instead (step 2) and leave the publish command alone.
- **`npm deprecate` / any PUT returning 404 from a terminal** means the logged-in npm account lacks write access to that package (run `npm whoami`; the maintainer is `pfaff_digital`), or the package disallows the token in use. It is the same masked 404 CI gets without a Trusted Publisher.
- **JSR after the Deno announcement (Oct 2026):** JSR continues, with its infrastructure moving to Cloudflare; only the Deno runtime (one year of maintenance) and Deno Deploy (six months) are winding down. `npx jsr publish` still downloads a Deno binary, so it is blocked in sandboxes that can't reach `dl.deno.land`; approximate the slow-types check with `npx tsc -p tsconfig.json --declaration --emitDeclarationOnly --isolatedDeclarations --outDir /tmp/iso` (zero errors) and `grep -rn "declare global" src` (no hits outside tests).
- **First publish of a *new* package** is a one-time manual bootstrap: OIDC trusted publishing can't attach to a package that doesn't exist yet (chicken-and-egg). So the maintainer runs `npm publish --access public` for the new package (logged in, 2FA), **then** configures its Trusted Publisher in the npm UI (repo `webmcpui/webmcpui`, workflow `release.yml`) and sets "require 2FA / disallow tokens". Only after that does CI publish it on future tags. The very first version has **no provenance** (manual publish); subsequent CI releases do. (react + vue were bootstrapped this way at 0.3.0.)
- **JSR rejects `declare global`** even with `--allow-slow-types`. Element files must not carry the `HTMLElementTagNameMap` augmentation; it's re-injected into the npm `.d.ts` by `packages/core/scripts/append-global-dts.mjs` (postbuild). **New elements must be added to that script** (and to `register.ts` + `index.ts`). New elements with a react/vue wrapper also need the wrapper exported from `packages/react/src/index.ts` + `packages/vue/src/index.ts`.
