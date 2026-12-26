# Deploying reaforweb.com on Cloudflare

The website runs on **Cloudflare Workers** via the official
[OpenNext adapter](https://opennext.js.org/cloudflare). GitHub Actions checks, builds and
deploys it on every push to `main`. See [what a push does](#what-a-push-does).
Building locally on Windows isn't supported by OpenNext, so let CI do it.

For the separate Docker upload server and the `REA_UPLOAD_ORIGIN` setting that points the
upload page at it, see [hosted uploads](hosted-uploads.md). Keep R2/Redis/Docker
credentials on that service, not the Cloudflare frontend.

**What goes live:** the demos, the explorer, `/open` (local mode) and Ask (the
configured free tier plus bring your own key). Verify a real free question after
deploying the AI binding: the checks after a deploy only see that the binding is there.

The upload page is part of this site too, but it sends files straight to the separately hosted
Linux service at `uploads.reaforweb.com`, and maps come back from there. **A push updates this
site only, not that server.** See the [disk upload guide](public-disk-uploads.md).

## One-time setup (about 15 minutes, all in your browser)

### 1. Start with the free address (a domain is optional)
No purchased domain is needed for the first deployment. The worker uses
`https://reaforweb.<your-subdomain>.workers.dev`. If you want a domain later:
- **Buying it:** Cloudflare dashboard → **Domain Registration → Register Domains** → search `reaforweb.com`.
- **Already own it elsewhere:** dashboard → **Add a domain** → follow the steps to point
  its nameservers at Cloudflare.

### 2. Turn on Workers
Dashboard → **Workers & Pages**. Open it once; the first time it asks you to pick a
free `*.workers.dev` subdomain. Pick anything (e.g. your username).

### 3. Create an API token and find your account ID
- **Token:** top-right profile icon → **My Profile → API Tokens → Create Token** →
  use the **"Edit Cloudflare Workers"** template → under *Account Resources* choose your
  account. For the `workers.dev` deployment, no custom zone is needed. If you later
  add a custom domain, scope *Zone Resources* to that domain → **Create Token**. Copy it
  (it's shown once). Treat it like a password.
- **Account ID:** **Workers & Pages** overview → right sidebar → **Account ID** → copy.

### 4. Give GitHub the two values
GitHub → your repo **sulaimwn/REA-For-Web** → **Settings → Secrets and variables →
Actions → New repository secret**. Add both:

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | the token from step 3 |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID from step 3 |

### 5. Deploy
Push from GitHub Desktop. In GitHub → **Actions → "Deploy website to Cloudflare"**,
the run should go green in about five minutes. The site is then live at
`https://reaforweb.<your-subdomain>.workers.dev`.

(Before step 4 the workflow still runs, but only builds. It shows a note saying deploy was skipped.)

### 6. Point reaforweb.com at it (about 2 minutes, in your browser)
Once a deploy has succeeded (the `reaforweb` Worker exists):
1. Cloudflare dashboard → **Workers & Pages** → **reaforweb** → **Domains** → **Add Domain**.
2. Select the existing `reaforweb.com` domain. Leave **Subdomain** empty, keep **Production** selected,
   and click **Add domain**. Repeat with `www` in **Subdomain** for `www.reaforweb.com`.

Cloudflare creates the DNS record and the HTTPS certificate. It usually works within a few minutes.
Later deploys keep the domain, and no token changes are needed.

(Alternative: uncomment the `routes` block in `apps/web/wrangler.jsonc`. That makes the deploy manage the domain,
but the API token then also needs **Zone → Workers Routes → Edit** for reaforweb.com, so the dashboard is simpler.)

### 7. Turn on HTTPS everywhere (one switch)
Cloudflare dashboard → **reaforweb.com** → **SSL/TLS** → **Edge Certificates** → **Always Use HTTPS** → on.

Without it the site also answers on plain `http://`, where someone on the same Wi-Fi could change a page and read a
Claude key typed into it. The site itself sends `http://` and `www.` addresses to `https://reaforweb.com` as well
(`redirects` in `apps/web/next.config.ts`), but only for pages. The switch covers every file.

## What a push does
A push to `main` runs `.github/workflows/deploy-cloudflare.yml`:

| Job | What it does | Red means |
|---|---|---|
| `verify` | Types and unit tests of every workspace | Nothing was deployed |
| `browser` | Builds the site, checks how much JavaScript each page loads, uses it in Chrome (`web.yml`) | Nothing was deployed |
| `deploy` | Builds for Cloudflare and deploys, once both of the above pass | Nothing new is live |
| `live` | Looks at reaforweb.com from outside (`scripts/check-live.mjs`) | The new version **is** live, and something on it is wrong |

- A push that only changes documentation (`*.md`, `docs/`, `notes/`) runs none of this.
- To deploy `main` again: **Actions → Deploy website to Cloudflare → Run workflow**. In an emergency, tick the box there
  to skip the browser tests.
- To go back to the previous version: `npx wrangler rollback --name reaforweb`, or the dashboard under
  **Workers & Pages → reaforweb → Deployments**.
- To check the live site yourself: `node scripts/check-live.mjs`. It takes seconds and needs nothing installed.
- The CLI's website capture has its own workflow, `cli.yml`. It runs when the CLI, the adapter or the schema changes,
  and says nothing about the website.

## Costs
Cloudflare's free Workers plan allows 100,000 requests a day. After that, every page answers with an error until
midnight UTC. Opening a page uses one. Its scripts, fonts, pictures, icons and example data are files that Cloudflare
serves by itself, and those are free and unlimited. A free question uses a few, and a call to `/api/mcp` uses one.

So keep it that way: put files that don't change per visitor in `apps/web/public/`, and use plain `<a>` links. Next's
`<Link>` fetches every page it points to in advance, and each fetch counts. Check Cloudflare's current pricing page
before relying on exact limits.

**Ask questions:**
- **Free tier (T030):** by default, visitors ask without a key. The site answers with an open
  model (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) when the Workers AI binding is enabled, on your account's free Workers AI
  allowance: 10,000 neurons a day. The number of questions varies with their length and tool lookups.
  - **Enabled in this release's configuration.** The account was confirmed on **Workers Free** on 2026-10-13 (T038), so the
    `ai` binding in `apps/web/wrangler.jsonc` is enabled. Free questions require a successful deployment
    with that binding; verify a real question afterward. A purchased domain or an R2 subscription
    does not change the Workers plan. For a fork on another account, confirm the plan first, and
    comment the binding out if it's not Workers Free. Without the binding, Ask offers the visitor's
    own key. Do not enable it on Workers Paid without a reviewed hard account budget.
  - On the Workers Free plan, requests past the allowance fail instead of being billed. Visitors
    then see "Today's free questions are used up" and can use their own Claude key.
  - Each visitor is also limited to 12 model calls a minute and 40 a day, best effort per
    Cloudflare location.
  - **If you upgrade to Workers Paid,** usage past the allowance is billed ($0.011 per 1,000
    neurons). Remove the `ai` binding before upgrading to turn the free tier off. A spending
    alert is a notification and does not enforce a budget.
  - If a deploy fails with an authorization error about Workers AI, edit the API token from step 3
    and add **Account → Workers AI → Read**.
- **With their own key:** visitors' Claude questions are billed to their own Anthropic key, not to you.

## For maintainers
- Config: `apps/web/wrangler.jsonc`, `apps/web/open-next.config.ts`, `apps/web/next.config.ts`.
- Security and cache headers live in two places. Pages and the API get theirs from `apps/web/next.config.ts`. Files
  that Cloudflare serves by itself never reach the site's code, so theirs are in `apps/web/public/_headers`.
- Pages may only connect to the servers named in `connect-src` in `next.config.ts`. **When the site starts talking to
  another server, add it there**, or browsers will refuse the request in production. The upload server's address is
  in it too: if you change `REA_UPLOAD_ORIGIN` in `wrangler.jsonc`, set the same variable for the build.
- The picture a link shows is `public/og-image.png`, or for an example its own map, drawn before each build by
  `scripts/build-share-images.mjs`. Sites that show previews keep them for days.
- For a copy of this site on another domain, also change `SITE_URL` in `apps/web/lib/site.ts`, the domain in
  `next.config.ts`, and the `live` job.
- Scripts (Linux/macOS/WSL): `npm run build:packages`, then `npm run cf:build -w @rea-studio/web`
  (`cf:preview` runs it locally in Cloudflare's runtime; `cf:deploy` deploys with your
  `CLOUDFLARE_API_TOKEN`).
- `cf:preview` uses the `offline` wrangler environment. It has no Workers AI binding, which would
  need a Cloudflare login even locally. On HTTP localhost, 127.0.0.1 and [::1], the
  Ask panel calls the live Cloudflare service directly, as the official upload
  host does. It needs internet access but no local credentials. A direct request
  to the preview's own `/api/ask/free` still returns 503 without a binding.
  Forks deployed on other domains use their own endpoint and AI binding.
- Pinned: Next.js `16.5.3`, `@opennextjs/cloudflare@1.21.2`, `wrangler@4.176.0`.
