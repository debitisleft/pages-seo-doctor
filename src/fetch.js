// Fetching with an explicit redirect chain, so the report can show the
// hop from the requested URL to the URL that actually served the page.
// No dependencies: global fetch (Node >= 20) with redirect: 'manual'.

const MAX_HOPS = 10;
const MAX_BYTES = 2_000_000;

/**
 * GET a URL, following redirects manually and recording each hop.
 * @returns {Promise<{finalUrl:string, status:number, text:string, chain:Array<{url:string,status:number,location:string|null}>}>}
 */
export async function fetchWithChain(url, { timeoutMs = 15000 } = {}) {
  const chain = [];
  let current = new URL(url).href;

  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const res = await fetch(current, {
      redirect: 'manual',
      headers: { 'user-agent': 'pages-seo-doctor/0.1.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const location = res.headers.get('location');
    chain.push({ url: current, status: res.status, location });

    if (res.status >= 300 && res.status < 400 && location) {
      if (hop === MAX_HOPS) throw new Error(`too many redirects following ${url}`);
      current = new URL(location, current).href;
      continue;
    }

    const text = await readCapped(res);
    return { finalUrl: current, status: res.status, text, chain };
  }
  throw new Error(`too many redirects following ${url}`);
}

async function readCapped(res) {
  if (!res.body) return await res.text();
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new Error(`response exceeds ${MAX_BYTES} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Fetch text if present; return null on 404/network error (robots/sitemap are optional). */
export async function fetchOptional(url) {
  try {
    const r = await fetchWithChain(url);
    return r.status === 200 ? r : null;
  } catch {
    return null;
  }
}
