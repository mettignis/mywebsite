# Research Garden

## Everyday use

- Website: `/research`, also linked from the Tasks menu. It shares the existing Tasks password and session cookie.
- Vault: private repository `mettignis/research-garden`.
- Local folder: `/Users/annamettifogo/Developer/research-garden`. In Obsidian choose **Open folder as vault**.
- Edit in Obsidian, commit and push `main`. The repository push webhook requests a production build of the website's `main` branch. Reload the website after that build completes.
- **Find a paper** searches Crossref by title or DOI/doi.org URL. Download the Markdown note and save it under `papers/` in Obsidian, then push. The site deliberately cannot write to GitHub.
- Crossref receives only explicitly submitted paper searches, not local note searches or note contents. It does not import PDFs and may not have metadata for every paper.

## Note format

```yaml
---
type: paper
title: Paper title
authors: [First Author, Second Author]
year: 2026
venue: Conference or journal
doi: 10.1234/example
url: https://doi.org/10.1234/example
pdf: attachments/papers/example.pdf
pages: 22
status: to-read
tags: [security, ux]
aliases: []
---
```

Kinds are `paper`, `concept`, `idea`, `note`. Folders `papers/`, `concepts/`, `ideas/` infer their corresponding kind when `type` is absent. Reading statuses: `to-read`, `reading`, `read`. Tags can be a YAML array or comma-separated text.

The default archive is a compact paper table: title opens notes, PDF opens the file in another tab, `pages` provides the page count, and status is read from the vault. Unknown pages/PDFs show a dash. `pdf` supports an HTTPS URL or a local PDF attachment path; local PDFs use the authenticated asset endpoint. Crossref imports retain PDF links and page ranges when supplied by the publisher. Writing remains in Obsidian, opened from a note using the vault's `obsidian://` link.

For the owner's iCloud workflow, the editable vault is stored in the Obsidian iCloud container; the original Developer path remains a symlink. Git's directory is kept outside iCloud with a standard separate git directory. The Mac profile uses Git for publishing; `.obsidian-mobile` uses PDF++ without Git. Local settings profiles are ignored by Git. PDF++ must write annotations into the actual PDF, rather than only showing plugin-specific highlights, for a normal browser PDF reader to display them. Activation/trust and iCloud propagation must be completed and checked on the actual devices; saving alone does not establish that the website has updated.

Supported: Markdown/GFM (tables, task lists, code, emphasis), YAML metadata, `[[Wiki links]]`, `[[Target|Alias]]`, unique basenames and YAML aliases, ordinary relative Markdown links, heading anchors, backlinks, local image and PDF links. Unresolved links remain readable plain text. Ambiguous basenames do not silently select a note. Headings use lowercase text with spaces replaced by hyphens.

Graph, Canvas, note/block transclusion, Dataview, plugin execution, math rendering and PDF full-text search/OCR remain in Obsidian in this first version. Note embeds become links; image embeds display protected local images. External images are not loaded automatically. Inline HTML is ignored. The website is a reader, not an Obsidian replacement.

## Private build and serving

- `scripts/prepare-research.mjs` retrieves the private vault using a **read-only repository deploy key**, available only in the Vercel production environment. It verifies GitHub SSH host keys using GitHub's HTTPS metadata API.
- It copies only Markdown and supported inert attachment formats into ignored `.research-vault/`, omitting hidden files, Git internals, templates and plugin configuration. Symlinks fail the build; malformed YAML fails the build. No vault code is executed.
- There is a 100 MB total snapshot guardrail to leave room for application code within the hosting function bundle limit. Keep a large PDF library elsewhere; original paper links work without importing binaries.
- Next file tracing packages this directory in server functions only. It never goes into `public/`, client source files, a public Git commit or a static export.
- Previews explicitly remove the snapshot and do not receive its key. A missing vault fails closed in production builds; an unavailable runtime snapshot displays a recoverable error without exposing content.
- Research routes are dynamic, `private, no-store`, noindex/noarchive and no-referrer. Proxy protection covers `/research/**` and `/api/research/**`; each page/API also checks the session before reading the vault or contacting Crossref.
- PDF/image responses have a private authenticated streaming endpoint with byte ranges, MIME allowlisting, nosniff, path validation and symlink rejection. Raw Markdown, YAML, Canvas, SVG and HTML have no public asset endpoint.
- Search runs over authenticated page data in the browser; it has no public search index. Backlinks are computed from the same private snapshot.
- A Vercel/GitHub provider administrator can access hosted data. This is access-controlled hosting, not end-to-end encryption from those providers.

## Configuration and maintenance

Production Vercel variables:

- `RESEARCH_REPOSITORY=mettignis/research-garden`
- `RESEARCH_DEPLOY_KEY`: dedicated SSH private key, **sensitive**, production only.
- Existing `TASKS_PASSWORD` and `TASKS_SESSION_SECRET` remain the shared authentication configuration.

The private repository's push webhook uses a dedicated Vercel Deploy Hook selecting the **website main branch**. The hook URL is a secret: do not copy it into this public repository or logs. GitHub webhooks fire for pushes on any branch; the hook always builds website main and reads vault main. Local saves without a Git push do not update the site. No Actions runner, database or extra hosting project is required.

Local `.env.local` has `RESEARCH_VAULT_PATH` pointing to the local vault. Run `npm run research:refresh` to refresh its private snapshot, then run the normal site. The production build command prepares its snapshot automatically. A failed build leaves the last successful deployment live; fix the note/build error and push again. The page shows the current vault revision for troubleshooting.

Rotate access by replacing the repository's read-only deploy key and production environment variable together. Delete the deploy hook/webhook to stop vault-triggered builds. If the feature is removed, also revoke its deploy key and remove the production variables and private snapshot; existing Tasks auth can stay intact.

## Verification

`node --test tests/research.test.cjs tests/tasks-sync.test.cjs tests/tasks-stats.test.cjs`

Also check the production build and unauthenticated responses for pages, RSC requests and attachment routes. Private text must be absent from `public/` and `.next/static/`. Direct Vercel deployment URLs use the same application authentication as the custom domain.
