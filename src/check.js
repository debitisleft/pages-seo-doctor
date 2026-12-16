// Pure checks: does a page agree with the host that actually serves it?
//
// The failure this targets: a site moves to a custom domain (GitHub Pages
// CNAME added, old host now 301s to the new one), but the canonical tags,
// og:url, sitemap.xml entries and robots.txt Sitemap line still name the
// old, redirecting host. Search engines are told the redirecting URL is
// canonical, so the new host inherits nothing. We lived this on
// 2026-12-14 across two repos; the fix was manual. This makes it a check.

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z-]+)\s*=\s*("[^"]*"|'[^']*')/g;
  let m;
  while ((m = re.exec(tag)) !== null) {
    attrs[m[1].toLowerCase()] = m[2].slice(1, -1);
  }
  return attrs;
}

/** All <link rel="canonical" href="..."> values in document order. */
export function extractCanonicals(html) {
  const out = [];
  const re = /<link\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = parseAttrs(m[0]);
    if ((attrs.rel || '').toLowerCase() === 'canonical' && attrs.href) {
      out.push(attrs.href);
    }
  }
  return out;
}

/** First <meta property="og:url" content="..."> value, or null. */
export function extractOgUrl(html) {
  const re = /<meta\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = parseAttrs(m[0]);
    if ((attrs.property || '').toLowerCase() === 'og:url' && attrs.content) {
      return attrs.content;
    }
  }
  return null;
}

/** All <loc> URLs from sitemap XML (also matches sitemap-index entries). */
export function extractSitemapLocs(xml) {
  if (!xml) return [];
  const out = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) out.push(m[1]);
  return out;
}

/** Sitemap: URLs declared in robots.txt (one per line, case-insensitive). */
export function extractRobotsSitemaps(robotsText) {
  if (!robotsText) return [];
  const out = [];
  for (const line of robotsText.split(/\r?\n/)) {
    const m = /^\s*Sitemap\s*:\s*(\S+)\s*$/i.exec(line);
    if (m) out.push(m[1]);
  }
  return out;
}

function tryUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Check one fetched page against its final (post-redirect) URL.
 *
 * @param {object} input
 * @param {string} input.finalUrl   URL that finally served the page (after redirects).
 * @param {string} input.html
 * @param {string} [input.sitemapText]  contents of the sitemap, if fetched.
 * @param {string} [input.robotsText]   contents of /robots.txt, if fetched.
 * @returns {{findings: Array<{code:string, level:'error'|'warn', message:string}>, canonicals: string[], ogUrl: string|null, sitemapLocs: string[]}}
 */
export function checkPage({ finalUrl, html, sitemapText = null, robotsText = null }) {
  const findings = [];
  const final = tryUrl(finalUrl);
  if (!final) {
    return {
      findings: [{ code: 'invalid_final_url', level: 'error', message: `final URL is not a valid URL: ${finalUrl}` }],
      canonicals: [],
      ogUrl: null,
      sitemapLocs: [],
    };
  }

  const canonicals = extractCanonicals(html);
  if (canonicals.length === 0) {
    findings.push({
      code: 'canonical_missing',
      level: 'warn',
      message: 'no <link rel="canonical"> tag found',
    });
  } else if (canonicals.length > 1) {
    findings.push({
      code: 'canonical_duplicate',
      level: 'error',
      message: `${canonicals.length} canonical tags found: ${canonicals.join(', ')}`,
    });
  }
  for (const href of canonicals) {
    const u = tryUrl(href);
    if (!u) {
      findings.push({
        code: 'canonical_relative',
        level: 'warn',
        message: `canonical is not an absolute URL: ${href}`,
      });
      continue;
    }
    if (u.host !== final.host) {
      findings.push({
        code: 'canonical_host_mismatch',
        level: 'error',
        message: `canonical host ${u.host} differs from serving host ${final.host} (canonical points at a different, possibly redirecting, host: ${href})`,
      });
    }
    if (final.protocol === 'https:' && u.protocol !== 'https:') {
      findings.push({
        code: 'canonical_scheme_mismatch',
        level: 'error',
        message: `canonical uses ${u.protocol} but the page is served over ${final.protocol}: ${href}`,
      });
    }
  }

  const ogUrl = extractOgUrl(html);
  if (ogUrl) {
    const u = tryUrl(ogUrl);
    if (!u) {
      findings.push({
        code: 'og_url_relative',
        level: 'warn',
        message: `og:url is not an absolute URL: ${ogUrl}`,
      });
    } else if (u.host !== final.host) {
      findings.push({
        code: 'og_url_host_mismatch',
        level: 'warn',
        message: `og:url host ${u.host} differs from serving host ${final.host}: ${ogUrl}`,
      });
    }
  }

  const sitemapLocs = extractSitemapLocs(sitemapText);
  const offHost = sitemapLocs.filter((loc) => {
    const u = tryUrl(loc);
    return !u || u.host !== final.host;
  });
  if (offHost.length > 0) {
    findings.push({
      code: 'sitemap_off_host',
      level: 'error',
      message: `${offHost.length} of ${sitemapLocs.length} sitemap <loc> entries are not on ${final.host} (e.g. ${offHost[0]})`,
    });
  }

  for (const declared of extractRobotsSitemaps(robotsText)) {
    const u = tryUrl(declared);
    if (!u) {
      findings.push({
        code: 'robots_sitemap_not_absolute',
        level: 'error',
        message: `robots.txt Sitemap line is not an absolute URL: ${declared}`,
      });
    } else if (u.host !== final.host) {
      findings.push({
        code: 'robots_sitemap_host_mismatch',
        level: 'warn',
        message: `robots.txt Sitemap host ${u.host} differs from serving host ${final.host}: ${declared}`,
      });
    }
  }

  return { findings, canonicals, ogUrl, sitemapLocs };
}

export function hasErrors(findings) {
  return findings.some((f) => f.level === 'error');
}
