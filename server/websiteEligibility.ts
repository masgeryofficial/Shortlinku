export type WebsiteEligibilityResult = {
  eligibilityStatus: 'approved' | 'rejected' | 'needs_improvement' | 'manual_review';
  eligibilityReasons: string[];
  eligibilityCheckedAt: string;
  eligibilityPolicyVersion: string;
  eligibilityHardBlocked: boolean;
};

const POLICY = 'shortlinku-website-policy-v1';

export function analyzeWebsiteHtml(html: string): WebsiteEligibilityResult {
  const checkedAt = new Date().toISOString();
  const text = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&amp;|&quot;|&#39;|&lt;|&gt;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = text.toLowerCase();
  const words = text.match(/[\p{L}\p{N}]{2,}/gu) || [];
  const reasons: string[] = [];

  // Severe violations require clear commercial solicitation, not editorial mentions.
  const sentences = lower.split(/[.!?;\n]+/).map((v) => v.trim()).filter(Boolean);
  const gamblingTerms = /\b(slot online|slot gacor|judi online|casino online|kasino online|taruhan online|betting site)\b/i;
  const gamblingCta = /\b(daftar sekarang|deposit sekarang|bonus deposit|bonus member|pasang taruhan|main sekarang|klik untuk bermain|link alternatif|register now|bet now|claim bonus|play casino)\b/i;
  const adultTerms = /\b(porn site|adult cam|live sex|jasa escort|booking escort|layanan seksual)\b/i;
  const adultCta = /\b(booking sekarang|pesan sekarang|chat sekarang|bayar sekarang|harga layanan|order now|book now|private show)\b/i;
  const drugSale = /\b(jual|menjual|pesan|order|beli|tersedia|ready stock)\b.{0,70}\b(sabu|narkoba|heroin|cocaine|kokain|ekstasi)\b/i;
  const severe = sentences.some((sentence) =>
    (gamblingTerms.test(sentence) && gamblingCta.test(sentence)) ||
    (adultTerms.test(sentence) && adultCta.test(sentence)) ||
    drugSale.test(sentence)
  );

  if (severe) {
    reasons.push('Ditemukan indikasi kuat promosi layanan terlarang; perlu pemblokiran kebijakan.');
  } else {
    if (words.length < 250) reasons.push(`Konten utama hanya ${words.length} kata; perlu ditingkatkan.`);
    if (!/<title\b[^>]*>[\s\S]*?<\/title>/i.test(html)) reasons.push('Judul halaman tidak ditemukan.');
    if (/lorem ipsum|under construction|coming soon/i.test(lower)) {
      reasons.push('Halaman masih berisi teks contoh atau belum selesai.');
    }
  }

  return {
    eligibilityStatus: severe ? 'rejected' : reasons.length ? 'needs_improvement' : 'approved',
    eligibilityReasons: reasons,
    eligibilityCheckedAt: checkedAt,
    eligibilityPolicyVersion: POLICY,
    eligibilityHardBlocked: severe,
  };
}

export async function scanWebsiteEligibility(
  rawUrl: string,
  isOutboundUrlSafe: (url: string) => Promise<{ safe: boolean; reason?: string }>,
): Promise<WebsiteEligibilityResult> {
  const manual = (reason: string): WebsiteEligibilityResult => ({
    eligibilityStatus: 'manual_review',
    eligibilityReasons: [reason],
    eligibilityCheckedAt: new Date().toISOString(),
    eligibilityPolicyVersion: POLICY,
    eligibilityHardBlocked: false,
  });

  let url: URL;
  try {
    url = new URL(rawUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      return manual('URL tidak memenuhi pemeriksaan keamanan.');
    }
  } catch {
    return manual('URL website tidak valid.');
  }

  const safety = await isOutboundUrlSafe(url.toString());
  if (!safety.safe) return manual(safety.reason || 'URL tidak lolos pemeriksaan keamanan.');

  try {
    const response = await fetch(url.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
      headers: { 'User-Agent': 'Shortlinku-WebsiteEligibility/1.0' },
    });
    if (response.status >= 300 && response.status < 400) return manual('Redirect perlu pemeriksaan manual.');
    if (!response.ok) return manual(`Website merespons HTTP ${response.status}.`);
    if (!/text\/html/i.test(response.headers.get('content-type') || '')) {
      return manual('Halaman utama bukan HTML.');
    }

    const reader = response.body?.getReader();
    if (!reader) return manual('Konten halaman tidak dapat dibaca.');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (size < 512 * 1024) {
        const part = await reader.read();
        if (part.done) break;
        const remaining = 512 * 1024 - size;
        const chunk = part.value.slice(0, remaining);
        chunks.push(chunk);
        size += chunk.length;
        if (chunk.length < part.value.length) break;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return analyzeWebsiteHtml(new TextDecoder().decode(bytes));
  } catch {
    return manual('Pemindaian gagal atau melewati batas waktu.');
  }
}
