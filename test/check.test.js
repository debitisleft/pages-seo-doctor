import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCanonicals,
  extractOgUrl,
  extractSitemapLocs,
  extractRobotsSitemaps,
  checkPage,
} from '../src/check.js';

const FINAL = 'https://tools.example.com/';

function page({ canonical = FINAL, og = FINAL, extraHead = '' } = {}) {
  return `<html><head>
    ${canonical ? `<link rel="canonical" href="${canonical}">` : ''}
    ${og ? `<meta property="og:url" content="${og}">` : ''}
    ${extraHead}
  </head><body>hi</body></html>`;
}

const HEALTHY_SITEMAP = `<?xml version="1.0"?><urlset>
  <url><loc>https://tools.example.com/</loc></url>
  <url><loc>https://tools.example.com/about</loc></url>
</urlset>`;
const HEALTHY_ROBOTS = 'User-agent: *\nSitemap: https://tools.example.com/sitemap.xml\n';

const codes = (findings) => findings.map((f) => f.code);

test('healthy page: no findings', () => {
  const { findings } = checkPage({
    finalUrl: FINAL,
    html: page({}),
    sitemapText: HEALTHY_SITEMAP,
    robotsText: HEALTHY_ROBOTS,
  });
  assert.deepEqual(findings, []);
});

test('canonical pointing at the old redirecting host is an error (the 2026-12-14 bug)', () => {
  const { findings } = checkPage({
    finalUrl: FINAL,
    html: page({ canonical: 'https://example.github.io/tools/' }),
    sitemapText: HEALTHY_SITEMAP,
    robotsText: HEALTHY_ROBOTS,
  });
  assert.ok(codes(findings).includes('canonical_host_mismatch'));
  assert.equal(findings.find((f) => f.code === 'canonical_host_mismatch').level, 'error');
});

test('duplicate canonicals are an error', () => {
  const html = page({ extraHead: `<link rel="canonical" href="${FINAL}">` });
  const { findings } = checkPage({ finalUrl: FINAL, html });
  assert.ok(codes(findings).includes('canonical_duplicate'));
});

test('missing canonical is a warning, not an error', () => {
  const { findings } = checkPage({ finalUrl: FINAL, html: page({ canonical: null, og: null }) });
  const f = findings.find((x) => x.code === 'canonical_missing');
  assert.ok(f);
  assert.equal(f.level, 'warn');
});

test('relative canonical is a warning', () => {
  const { findings } = checkPage({ finalUrl: FINAL, html: page({ canonical: '/tools/' }) });
  assert.ok(codes(findings).includes('canonical_relative'));
});

test('http canonical on an https page is an error', () => {
  const { findings } = checkPage({
    finalUrl: FINAL,
    html: page({ canonical: 'http://tools.example.com/' }),
  });
  assert.ok(codes(findings).includes('canonical_scheme_mismatch'));
});

test('og:url on another host is a warning', () => {
  const { findings } = checkPage({
    finalUrl: FINAL,
    html: page({ og: 'https://example.github.io/tools/' }),
  });
  const f = findings.find((x) => x.code === 'og_url_host_mismatch');
  assert.ok(f);
  assert.equal(f.level, 'warn');
});

test('sitemap entries on the redirecting host are an error, with a count', () => {
  const sitemap = `<urlset>
    <url><loc>https://example.github.io/tools/</loc></url>
    <url><loc>https://tools.example.com/</loc></url>
    <url><loc>https://example.github.io/tools/about</loc></url>
  </urlset>`;
  const { findings } = checkPage({ finalUrl: FINAL, html: page({}), sitemapText: sitemap });
  const f = findings.find((x) => x.code === 'sitemap_off_host');
  assert.ok(f);
  assert.equal(f.level, 'error');
  assert.match(f.message, /2 of 3/);
});

test('robots.txt Sitemap with a bare host (no scheme) is an error', () => {
  const { findings } = checkPage({
    finalUrl: FINAL,
    html: page({}),
    robotsText: 'User-agent: *\nSitemap: tools.example.com/sitemap.xml\n',
  });
  assert.ok(codes(findings).includes('robots_sitemap_not_absolute'));
});

test('robots.txt Sitemap on another host is a warning', () => {
  const { findings } = checkPage({
    finalUrl: FINAL,
    html: page({}),
    robotsText: 'Sitemap: https://example.github.io/sitemap.xml\n',
  });
  assert.ok(codes(findings).includes('robots_sitemap_host_mismatch'));
});

test('extractors handle attribute order, case and quotes', () => {
  const html = `<link href='https://tools.example.com/' rel='Canonical'>
                <META content="https://tools.example.com/" property="og:url">`;
  assert.deepEqual(extractCanonicals(html), ['https://tools.example.com/']);
  assert.equal(extractOgUrl(html), 'https://tools.example.com/');
});

test('sitemap and robots extractors', () => {
  assert.equal(extractSitemapLocs(HEALTHY_SITEMAP).length, 2);
  assert.deepEqual(extractRobotsSitemaps(HEALTHY_ROBOTS), [
    'https://tools.example.com/sitemap.xml',
  ]);
  assert.deepEqual(extractSitemapLocs(null), []);
  assert.deepEqual(extractRobotsSitemaps(null), []);
});
