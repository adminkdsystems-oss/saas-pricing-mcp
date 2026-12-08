import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;
const MAX_URLS_PER_GROUP = 10;
const MAX_REDIRECTS = 5;

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function isPrivateIp(rawIp) {
  const ip = String(rawIp || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIPv4(ip)) return isPrivateIpv4(ip);
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 (dotted or hex form e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (ip.startsWith('::ffff:')) {
      const tail = ip.slice(7);
      if (net.isIPv4(tail)) return isPrivateIpv4(tail);
      const hexParts = tail.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateIpv4(ipv4);
        }
      }
      return true;
    }
    if (
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      /^fe[89ab]/.test(ip) ||
      ip.startsWith('ff') ||
      ip.startsWith('64:ff9b:') ||
      ip.startsWith('100::') ||
      ip.startsWith('2001:db8:')
    ) {
      return true;
    }
    return false;
  }
  return false;
}

/**
 * Strict SSRF guard: allows only public http/https URLs and blocks loopback/private/metadata hosts.
 */
export function assertSafePublicUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('URL must be a non-empty string');
  }
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not allowed');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    isPrivateIp(host)
  ) {
    throw new Error(`Blocked private or internal host: ${host}`);
  }
  return parsed.href;
}

async function assertDnsResolvesPublic(urlStr) {
  const host = new URL(urlStr).hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error(`Blocked private IP: ${host}`);
    return;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`DNS resolution failed for ${host}`);
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error(`Blocked host resolving to private IP: ${host} -> ${rec.address}`);
    }
  }
}

export function scrubPiiText(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/g, '[redacted-phone]')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toIsoTimestamp(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const d = new Date(raw.trim());
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function readStreamWithLimit(res, limitBytes) {
  const contentLength = Number(res.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > limitBytes) {
    throw new Error(`Response exceeded ${limitBytes} byte limit`);
  }
  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > limitBytes) {
      throw new Error(`Response exceeded ${limitBytes} byte limit`);
    }
    return text;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limitBytes) {
      await reader.cancel();
      throw new Error(`Response exceeded ${limitBytes} byte limit`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchPublicText(rawUrl) {
  let currentUrl = assertSafePublicUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertDnsResolvesPublic(currentUrl);
    const res = await fetch(currentUrl, {
      headers: {
        'User-Agent': 'saas-pricing-mcp/0.1 (+https://github.com/adminkdsystems-oss/saas-pricing-mcp)',
        Accept: 'text/html,application/xhtml+xml,application/xml,application/rss+xml,application/atom+xml,text/plain;q=0.9'
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000)
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`Redirect without Location header from ${currentUrl}`);
      if (hop === MAX_REDIRECTS) throw new Error(`Too many redirects from ${rawUrl}`);
      currentUrl = assertSafePublicUrl(new URL(location, currentUrl).href);
      continue;
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${currentUrl}`);
    }

    const text = await readStreamWithLimit(res, MAX_RESPONSE_BYTES);
    return { finalUrl: currentUrl, text };
  }

  throw new Error(`Too many redirects from ${rawUrl}`);
}

/**
 * Parse public RSS or Atom changelog XML into normalized records.
 */
export function parseChangelogXml(xml, sourceUrl, maxItems = 25) {
  const host = new URL(sourceUrl).hostname;
  const fetchedAt = new Date().toISOString();
  const records = [];

  const blocks = [
    ...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi),
    ...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)
  ];

  for (const m of blocks) {
    if (records.length >= maxItems) break;
    const block = m[0];
    const title = scrubPiiText(stripTags((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')));
    if (!title) continue;

    const rawLink =
      block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ||
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ||
      sourceUrl;
    const rawDate =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ||
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1] ||
      block.match(/<published[^>]*>([\s\S]*?)<\/published>/i)?.[1] ||
      null;
    const rawDesc =
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ||
      block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ||
      block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1] ||
      block.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1] ||
      '';
    const summary = scrubPiiText(stripTags(rawDesc.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))).slice(0, 280);

    let itemUrl = sourceUrl;
    try { itemUrl = assertSafePublicUrl(rawLink.trim()); } catch {}

    records.push({
      recordType: 'changelog',
      vendorHost: host,
      sourceUrl,
      title,
      priceMention: null,
      billingCycle: null,
      publishedAt: toIsoTimestamp(rawDate),
      summary,
      itemUrl,
      fetchedAt
    });
  }
  return records;
}

/**
 * Parse public SaaS pricing HTML into normalized pricing tier mentions.
 */
export function parsePricingHtml(html, sourceUrl, maxItems = 10) {
  const host = new URL(sourceUrl).hostname;
  const fetchedAt = new Date().toISOString();
  const text = stripTags(html);
  const records = [];
  const seen = new Set();

  const tierNames = 'Free|Starter|Basic|Hobby|Pro|Plus|Team|Teams|Business|Growth|Scale|Enterprise';
  const tierRegex = new RegExp(
    `\\b(${tierNames})\\b((?:(?!\\b(?:${tierNames})\\b)[^$€£]){0,70})(\\$\\s?\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\$\\s?\\d+(?:\\.\\d{1,2})?|€\\s?\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|£\\s?\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|Custom|Contact sales)`,
    'gi'
  );

  for (const m of text.matchAll(tierRegex)) {
    if (records.length >= maxItems) break;
    const tierName = m[1].trim();
    const priceMention = m[3].replace(/\s+/g, '').trim();
    const trailing = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
    const context = scrubPiiText(`${tierName}${m[2]}${priceMention}${trailing}`).slice(0, 240);
    const key = `${tierName.toLowerCase()}|${priceMention.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let billingCycle = null;
    if (/\/\s*mo|per\s+month|monthly/i.test(context)) billingCycle = 'monthly';
    else if (/\/\s*yr|per\s+year|annual|yearly/i.test(context)) billingCycle = 'annual';

    records.push({
      recordType: 'pricing',
      vendorHost: host,
      sourceUrl,
      title: `${host} — ${tierName} Plan`,
      priceMention,
      billingCycle,
      publishedAt: null,
      summary: context,
      itemUrl: sourceUrl,
      fetchedAt
    });
  }

  if (records.length === 0) {
    const pageTitle = scrubPiiText(stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || `${host} Pricing`));
    records.push({
      recordType: 'pricing',
      vendorHost: host,
      sourceUrl,
      title: pageTitle,
      priceMention: null,
      billingCycle: null,
      publishedAt: null,
      summary: scrubPiiText(text).slice(0, 240),
      itemUrl: sourceUrl,
      fetchedAt
    });
  }

  return records;
}

export async function fetchSaasIntel({
  pricingUrls = [],
  changelogUrls = [],
  maxItems = 25
} = {}) {
  const cap = Math.min(Math.max(Number(maxItems) || 25, 1), 500);
  const safePricing = (Array.isArray(pricingUrls) ? pricingUrls : []).filter((u) => typeof u === 'string' && u.trim()).slice(0, MAX_URLS_PER_GROUP);
  const safeChangelogs = (Array.isArray(changelogUrls) ? changelogUrls : []).filter((u) => typeof u === 'string' && u.trim()).slice(0, MAX_URLS_PER_GROUP);

  const results = [];
  const skipped = [];

  for (const url of safePricing) {
    if (results.length >= cap) break;
    try {
      const { finalUrl, text } = await fetchPublicText(url);
      const items = parsePricingHtml(text, finalUrl, cap - results.length);
      results.push(...items);
    } catch (err) {
      skipped.push(`${url}: ${err.message}`);
      console.warn(`Skipped pricing URL (${url}): ${err.message}`);
    }
  }

  for (const url of safeChangelogs) {
    if (results.length >= cap) break;
    try {
      const { finalUrl, text } = await fetchPublicText(url);
      const items = parseChangelogXml(text, finalUrl, cap - results.length);
      results.push(...items);
    } catch (err) {
      skipped.push(`${url}: ${err.message}`);
      console.warn(`Skipped changelog URL (${url}): ${err.message}`);
    }
  }

  return { records: results.slice(0, cap), skipped };
}