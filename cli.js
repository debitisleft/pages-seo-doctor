#!/usr/bin/env node
// pages-seo-doctor: check that a GitHub Pages site's canonical tags, og:url,
// sitemap.xml and robots.txt all point at the host that actually serves it —
// not at an old host that now redirects there.
//
// Usage:
//   node cli.js --url https://example.com/
//   node cli.js --url https://example.github.io/repo/ --fail-on-error
//   node cli.js --url https://example.com/ --json

import { checkPage, hasErrors } from './src/check.js';
import { fetchWithChain, fetchOptional } from './src/fetch.js';

function parseArgs(argv) {
  const args = { url: null, sitemap: null, robots: null, json: false, failOnError: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') args.url = argv[++i];
    else if (a === '--sitemap') args.sitemap = argv[++i];
    else if (a === '--robots') args.robots = argv[++i];
    else if (a === '--json') args.json = true;
    else if (a === '--fail-on-error') args.failOnError = true;
    else if (a === '-h' || a === '--help') args.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

const HELP = `pages-seo-doctor — canonical / og:url / sitemap / robots agreement check

  --url <url>        Page to check (default: required)
  --sitemap <url>    Sitemap URL override (default: robots.txt Sitemap line, else <origin>/sitemap.xml)
  --robots <url>     robots.txt URL override (default: <origin>/robots.txt)
  --json             Machine-readable output
  --fail-on-error    Exit 2 when any error-level finding exists

Exit codes: 0 = no errors, 1 = usage/fetch failure, 2 = errors with --fail-on-error`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (!args.url) {
    console.error(HELP);
    return 1;
  }

  const page = await fetchWithChain(args.url);
  if (page.status !== 200) {
    const msg = `GET ${args.url} returned HTTP ${page.status} (final: ${page.finalUrl})`;
    if (args.json) console.log(JSON.stringify({ url: args.url, error: msg }, null, 2));
    else console.error(`[BROKEN] ${msg}`);
    return 1;
  }

  const origin = new URL(page.finalUrl).origin;

  const robotsRes = args.robots
    ? await fetchOptional(args.robots)
    : await fetchOptional(`${origin}/robots.txt`);
  const robotsText = robotsRes ? robotsRes.text : null;

  let sitemapUrl = args.sitemap;
  if (!sitemapUrl && robotsText) {
    const m = /^\s*Sitemap\s*:\s*(\S+)/im.exec(robotsText);
    if (m) {
      try {
        sitemapUrl = new URL(m[1], origin).href;
      } catch {
        sitemapUrl = null; // reported by checkPage as not-absolute
      }
    }
  }
  if (!sitemapUrl) sitemapUrl = `${origin}/sitemap.xml`;
  const sitemapRes = await fetchOptional(sitemapUrl);
  const sitemapText = sitemapRes ? sitemapRes.text : null;

  const { findings, canonicals, ogUrl, sitemapLocs } = checkPage({
    finalUrl: page.finalUrl,
    html: page.text,
    sitemapText,
    robotsText,
  });

  const report = {
    requestedUrl: args.url,
    finalUrl: page.finalUrl,
    redirectHops: page.chain.length - 1,
    chain: page.chain,
    canonicals,
    ogUrl,
    sitemapUrl: sitemapRes ? sitemapRes.finalUrl : null,
    sitemapLocCount: sitemapLocs.length,
    robotsFetched: Boolean(robotsRes),
    findings,
    healthy: !hasErrors(findings),
  };

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`pages-seo-doctor: ${page.finalUrl}`);
    if (report.redirectHops > 0) {
      console.log(`  entry URL redirects ${report.redirectHops} hop(s) to the serving host`);
    }
    if (findings.length === 0) {
      console.log('  [OK] canonical, og:url, sitemap and robots.txt agree with the serving host');
    }
    for (const f of findings) {
      console.log(`  [${f.level === 'error' ? 'BROKEN' : 'WARN'}] ${f.code}: ${f.message}`);
    }
    console.log(`  [${report.healthy ? 'HEALTHY' : 'BROKEN'}] ${findings.filter((f) => f.level === 'error').length} error(s), ${findings.filter((f) => f.level === 'warn').length} warning(s)`);
  }

  return args.failOnError && hasErrors(findings) ? 2 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(`[BROKEN] ${err.message}`);
    process.exit(1);
  });
