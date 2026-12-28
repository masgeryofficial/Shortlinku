import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';

const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

export type WebsiteScanFinding = {
  category: string;
  severity: 'high' | 'medium';
  evidence: string;
};

export type WebsiteScanResult = {
  ok: boolean;
  recommendation: 'approved' | 'manual_review' | 'needs_improvement';
  scannedAt: string;
  policyVersion: string;
  pageTitle: string;
  textLength: number;
  contentHash: string;
  findings: WebsiteScanFinding[];
  error?: string;
};

function ipv6ToBigInt(ip: string): bigint | null {
  const value = ip.toLowerCase().split('%')[0];
  if (value.includes('.')) return null;

  const halves = value.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];

  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length >= 8) return null;

  const groups = [
    ...left,
    ...Array(halves.length === 2 ? 8 - left.length - right.length : 0).fill('0'),
    ...right,
  ];

  if (groups.length !== 8 || groups.some((x) => !/^[0-9a-f]{1,4}$/.test(x))) return null;

  return groups.reduce((result, group) => (result << 16n) | BigInt(`0x${group}`), 0n);
}

function ipv6InPrefix(value: bigint, prefix: bigint, bits: number): boolean {
  return (value >> BigInt(128 - bits)) === (prefix >> BigInt(128 - bits));
}

function isPublicIp(ip: string): boolean {
  const family = net.isIP(ip);

  if (family === 4) {
    const [a, b, c] = ip.split('.').map(Number);

    if (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    ) return false;

    return true;
  }

  if (family === 6) {
    const value = ipv6ToBigInt(ip);
    if (value === null) return false;

    // Global Unicast only: 2000::/3.
    if (!ipv6InPrefix(value, 0x20000000000000000000000000000000n, 3)) return false;

    const blocked: Array<[bigint, number]> = [
      [0x20010db8000000000000000000000000n, 32], // Documentation
      [0x20010000000000000000000000000000n, 23], // IETF special purpose
      [0x20020000000000000000000000000000n, 16], // 6to4
      [0x3fff0000000000000000000000000000n, 20], // Documentation
    ];

    return !blocked.some(([prefix, bits]) => ipv6InPrefix(value, prefix, bits));
  }

  return false;
}
async function resolvePublicAddresses(hostname: string) {
  if (net.isIP(hostname)) {
    if (!isPublicIp(hostname)) throw new Error('Alamat IP tujuan tidak diizinkan.');
    return [{ address: hostname, family: net.isIP(hostname) }];
  }

  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some((r) => !isPublicIp(r.address))) {
    throw new Error('Domain mengarah ke alamat IP privat atau tidak aman.');
  }
  return records;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function extractPage(html: string) {
  const title = decodeHtml(
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''
  ).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);

  const text = decodeHtml(
    html
      .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();

  return { title, text };
}

function inspectContent(text: string): WebsiteScanFinding[] {
  const findings: WebsiteScanFinding[] = [];
  const normalized = text.toLowerCase();

  const checks: Array<{
    category: string;
    severity: 'high' | 'medium';
    patterns: RegExp[];
    evidence: string;
  }> = [
    {
      category: 'phishing_or_scam',
      severity: 'high',
      patterns: [
        /verify your account.{0,80}send.{0,40}password/i,
        /kirim.{0,40}password.{0,60}rekening/i,
        /menangkan hadiah.{0,80}bayar biaya/i,
        /jaminan keuntungan.{0,60}tanpa risiko/i
      ],
      evidence: 'Ditemukan pola ajakan yang berpotensi menipu atau mencuri kredensial.'
    },
    {
      category: 'illegal_activity',
      severity: 'high',
      patterns: [
        /jual beli.{0,30}(narkoba|obat terlarang|dokumen palsu)/i,
        /jasa.{0,30}(peretasan akun|pencurian data|pemalsuan dokumen)/i
      ],
      evidence: 'Ditemukan indikasi penawaran aktivitas ilegal.'
    },
    {
      category: 'gambling',
      severity: 'medium',
      patterns: [
        /(situs|link|daftar).{0,30}(judi online|slot gacor|togel online)/i,
        /(deposit|tarik dana).{0,50}(slot|togel|judi)/i
      ],
      evidence: 'Ditemukan pola promosi perjudian yang perlu ditinjau.'
    },
    {
      category: 'malware_or_phishing',
      severity: 'medium',
      patterns: [
        /unduh.{0,40}(apk mod|aplikasi bajakan).{0,50}(nonaktifkan|matikan).{0,30}(antivirus|play protect)/i,
        /masukkan.{0,40}(otp|kode verifikasi).{0,50}(keamanan akun|hadiah)/i
      ],
      evidence: 'Ditemukan pola yang berpotensi mengarahkan pengguna ke aktivitas berbahaya.'
    },
    {
      category: 'adult_content',
      severity: 'medium',
      patterns: [
        /(video|foto|konten).{0,30}(porno|seks eksplisit)/i,
        /(pornografi|konten seksual eksplisit)/i
      ],
      evidence: 'Ditemukan indikasi promosi konten seksual eksplisit.'
    }
  ];

  for (const check of checks) {
    if (check.patterns.some((pattern) => pattern.test(normalized))) {
      findings.push({
        category: check.category,
        severity: check.severity,
        evidence: check.evidence
      });
    }
  }

  return findings;
}

async function fetchPinned(url: URL, addresses: Array<{ address: string; family: number }>) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const selected = addresses[0];

    const options: any = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: {
        'User-Agent': 'Shortlinku-WebsiteScanner/1.0',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Encoding': 'identity',
        'Connection': 'close'
      },
      timeout: TIMEOUT_MS,
      lookup: (_hostname: string, options: any, callback: Function) => {
        if (!selected?.address || !selected.family) {
          callback(new Error('Alamat DNS tervalidasi tidak tersedia.'));
          return;
        }

        if (options?.all) {
          callback(null, addresses);
          return;
        }

        callback(null, selected.address, selected.family);
      }
    };

    const req = transport.request(options, (res) => {
      const chunks: Buffer[] = [];
      let total = 0;

      const contentType = String(res.headers['content-type'] || '').toLowerCase();
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
        res.resume();
        resolve({ status: res.statusCode, headers: res.headers, body: '' });
        return;
      }

      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        res.resume();
        reject(new Error('Halaman tujuan bukan dokumen HTML.'));
        return;
      }

      res.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BYTES) {
          req.destroy(new Error('Ukuran halaman melebihi batas 1 MB.'));
          return;
        }
        chunks.push(Buffer.from(chunk));
      });

      res.on('end', () => resolve({
        status: res.statusCode || 0,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });

    req.on('timeout', () => req.destroy(new Error('Waktu pemeriksaan website habis.')));
    req.on('error', reject);
    req.end();
  });
}

export async function scanWebsiteUrl(rawUrl: string): Promise<WebsiteScanResult> {
  const scannedAt = new Date().toISOString();

  const fail = (error: string): WebsiteScanResult => ({
    ok: false,
    recommendation: 'manual_review',
    scannedAt,
    policyVersion: 'shortlinku-website-scan-v1',
    pageTitle: '',
    textLength: 0,
    contentHash: '',
    findings: [],
    error
  });

  try {
    let current = new URL(rawUrl);

    for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
      if (!['http:', 'https:'].includes(current.protocol)) {
        return fail('Hanya URL HTTP dan HTTPS yang diperbolehkan.');
      }
      if (current.username || current.password) {
        return fail('URL dengan kredensial tidak diperbolehkan.');
      }
      if (current.port && !['80', '443'].includes(current.port)) {
        return fail('Port tujuan tidak diperbolehkan.');
      }

      const addresses = await resolvePublicAddresses(current.hostname);
      const response = await fetchPinned(current, addresses);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.location;
        if (!location || redirect === MAX_REDIRECTS) {
          return fail('Redirect tidak valid atau melebihi batas.');
        }
        const nextUrl = new URL(location, current);
        if (current.protocol === 'https:' && nextUrl.protocol !== 'https:') {
          return fail('Redirect dari HTTPS ke HTTP tidak diperbolehkan.');
        }
        current = nextUrl;
        continue;
      }

      if (response.status < 200 || response.status >= 300) {
        return fail(`Website mengembalikan HTTP ${response.status}.`);
      }

      const { title, text } = extractPage(response.body);
      const findings = inspectContent(text);
      const contentHash = crypto.createHash('sha256')
        .update(text.toLowerCase().replace(/\s+/g, ' ').trim())
        .digest('hex');

      let recommendation: WebsiteScanResult['recommendation'] = 'approved';
      if (findings.length) recommendation = 'manual_review';
      else if (text.length < 500) recommendation = 'needs_improvement';

      return {
        ok: true,
        recommendation,
        scannedAt,
        policyVersion: 'shortlinku-website-scan-v1',
        pageTitle: title,
        textLength: text.length,
        contentHash,
        findings
      };
    }

    return fail('Pemeriksaan website tidak selesai.');
  } catch (error: any) {
    return fail(String(error?.message || 'Gagal memeriksa website.'));
  }
}
