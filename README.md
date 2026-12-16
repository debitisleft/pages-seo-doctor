# pages-seo-doctor

Check that a GitHub Pages site's **canonical tags, `og:url`, `sitemap.xml`
and `robots.txt` all point at the host that actually serves the site** — not
at an old hostname that now redirects there.

The failure this catches, after adding a custom domain to a Pages site:

- canonical tag pointing to redirected URL (`username.github.io/…` while the
  site is served from `example.com`)
- `sitemap.xml` still listing `github.io` URLs (sitemap off-host URLs)
- canonical tag on the wrong host after a custom-domain move, so search
  engines keep the old, redirecting URL as canonical and the new domain
  inherits no indexing
- `og:url` naming the old host
- `robots.txt` `Sitemap:` line with a bare host instead of an absolute URL
- GitHub Pages custom domain canonical/sitemap mismatch: site answers on
  four hostnames, sitemap still points at `github.io`

Web SEO audit suites check some of this page-by-page, for a fee or a signup.
This is a zero-dependency CLI + GitHub Action aimed at the moment the drift
actually happens: the commit that adds (or changes) the `CNAME`.

## Usage

```bash
node cli.js --url https://tools.example.com/
node cli.js --url https://example.github.io/repo/ --fail-on-error
node cli.js --url https://example.com/ --json
```

Exit codes: `0` no errors, `1` usage/fetch failure, `2` errors found (only
with `--fail-on-error`).

As a GitHub Action, run it on push or on a schedule so a later host change
cannot silently re-break indexing:

```yaml
- uses: debitisleft/pages-seo-doctor@v0.1.0
  with:
    url: https://tools.example.com/
    fail-on-error: 'true'
```

## What it checks

| Check | Level | Meaning |
|---|---|---|
| `canonical_host_mismatch` | error | canonical host ≠ serving host |
| `canonical_scheme_mismatch` | error | http canonical on an https page |
| `canonical_duplicate` | error | more than one canonical tag |
| `sitemap_off_host` | error | sitemap `<loc>` entries off the serving host |
| `robots_sitemap_not_absolute` | error | `Sitemap:` line is not an absolute URL |
| `canonical_missing` | warn | no canonical tag |
| `canonical_relative` / `og_url_relative` | warn | relative URL where tooling expects absolute |
| `og_url_host_mismatch` | warn | `og:url` host ≠ serving host |
| `robots_sitemap_host_mismatch` | warn | `Sitemap:` host ≠ serving host |

## Honest limits

- Checks one page (the URL you give it), plus that origin's sitemap and
  robots.txt. It does not crawl the whole site.
- A cross-host canonical is sometimes legitimate (syndicated duplicates).
  On a GitHub Pages site with its own domain it is almost always drift,
  which is why it is an error here.
- It reports; it does not rewrite your templates. The fix is usually a
  one-line base-URL change in the site generator config.

## Requirements

Node ≥ 20. No dependencies.

## Related

[`pages-domain-doctor`](https://github.com/debitisleft/pages-domain-doctor)
checks the other half of a custom-domain move: DNS, the `CNAME` file, TLS
certificate state and HTTPS enforcement.

## License

MIT
