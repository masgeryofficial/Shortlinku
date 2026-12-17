export function getPublicSdkOrigin(explicitSdkBaseUrl?: string | null, fallbackOrigin?: string): string {
  const candidates = [
    explicitSdkBaseUrl,
    fallbackOrigin,
    typeof window !== 'undefined' ? window.location.origin : '',
  ];
  for (const raw of candidates) {
    const clean = String(raw || '').trim().replace(/\/+$/, '');
    if (!clean || !/^https:\/\//i.test(clean)) continue;
    try {
      const host = new URL(clean).hostname.toLowerCase();
      if (
        host.startsWith('ais-dev-') ||
        host.startsWith('ais-pre-') ||
        host === 'localhost' ||
        host === '127.0.0.1'
      ) {
        continue;
      }
      return clean;
    } catch {
      continue;
    }
  }
  return '';
}

export function buildUniversalAdEmbedSnippet(
  unit: { id: string; name: string; format: string; size: string; embedToken?: string },
  mode: 'html' | 'blogger' | 'php' = 'html',
  options?: { testMode?: boolean; sdkBaseUrl?: string | null; fallbackOrigin?: string }
): string {
  const configuredOrigin = getPublicSdkOrigin(options?.sdkBaseUrl, options?.fallbackOrigin);
  const origin = configuredOrigin || 'https://SDK_BASE_URL_NOT_CONFIGURED';
  const unconfiguredNotice = configuredOrigin
    ? ''
    : `<!-- STATUS: SDK_BASE_URL NOT CONFIGURED (isi Secret SDK_BASE_URL dengan URL Cloud Run / custom domain saat hosting tersedia) -->\n`;
  const fmtAttr = unit.format === 'responsive_banner' ? 'auto' : unit.format;
  const isTest = Boolean(options?.testMode);
  const tokenAttr = unit.embedToken ? `\n  data-token="${unit.embedToken}"` : '';
  const testAttr = isTest ? `\n  data-test="1"` : '';
  const divTestAttr = isTest ? ` data-test="1"` : '';
  const containerDiv = `<div class="shortlinku-ad" data-unit="${unit.id}" data-format="${unit.format}" data-size="${unit.size}"${unit.embedToken ? ` data-token="${unit.embedToken}"` : ''}${divTestAttr} style="display:block;width:100%;min-height:1px;"><!-- shortlinku-ad --></div>`;

  if (mode === 'blogger') {
    return `${unconfiguredNotice}<!-- Shortlinku Ad Code${isTest ? ' [MODE UJI]' : ''}: ${unit.name} (${unit.size}) -->
${containerDiv}
<script async="async" crossorigin="anonymous"
  src="${origin}/ads.js?unit=${encodeURIComponent(unit.id)}${isTest ? '&amp;test=1' : ''}"
  data-ad-unit="${unit.id}"
  data-ad-format="${fmtAttr}"
  data-size="${unit.size}"${tokenAttr}${testAttr}>
</script>`;
  }

  if (mode === 'php') {
    return `<?php
// Shortlinku Ad Code Integration${isTest ? ' [TEST MODE]' : ''}: ${unit.name} (${unit.format} - ${unit.size})
${configuredOrigin ? '' : '// STATUS: SDK_BASE_URL NOT CONFIGURED — isi env SDK_BASE_URL sebelum deploy eksternal\n'}?>
${containerDiv}
<script async="async" crossorigin="anonymous"
  src="${origin}/ads.js?unit=${encodeURIComponent(unit.id)}${isTest ? '&test=1' : ''}"
  data-ad-unit="${unit.id}"
  data-ad-format="${fmtAttr}"
  data-size="${unit.size}"${tokenAttr}${testAttr}>
</script>`;
  }

  return `${unconfiguredNotice}${containerDiv}
<script async="async" crossorigin="anonymous"
  src="${origin}/ads.js?unit=${encodeURIComponent(unit.id)}${isTest ? '&test=1' : ''}"
  data-ad-unit="${unit.id}"
  data-ad-format="${fmtAttr}"
  data-size="${unit.size}"${tokenAttr}${testAttr}>
</script>`;
}

export function buildTestPlacementSnippet(
  unitId: string,
  size = '300x250',
  origin?: string | null,
  format?: string,
  fallbackOrigin?: string
): string {
  const configuredOrigin = getPublicSdkOrigin(origin, fallbackOrigin);
  const host = configuredOrigin || 'https://SDK_BASE_URL_NOT_CONFIGURED';
  const unconfiguredNotice = configuredOrigin
    ? ''
    : `<!-- STATUS: SDK_BASE_URL NOT CONFIGURED -->\n`;
  const formatAttr = format ? ` data-format="${format}"` : '';
  return `${unconfiguredNotice}<!-- Shortlinku Temporary Diagnostic Ad Placement (${unitId}) -->
<div class="shortlinku-ad" data-unit="${unitId}"${formatAttr} data-size="${size}" data-debug="1" data-test="1" style="display:block;width:100%;min-height:1px;"><!-- shortlinku-test --></div>
<script async="async" crossorigin="anonymous" src="${host}/sdk/adnetwork.js?debug=1&amp;unit=${encodeURIComponent(unitId)}"></script>
<script>
  window.__shortlinkuSdkHooks = {
    onStep: function(e) { console.log('[Shortlinku Test]', e.phase, e.detail); },
    onImpression: function(res) { console.log('[Shortlinku Impression OK]', res); },
    onClick: function(res) { console.log('[Shortlinku Click OK]', res); }
  };
</script>`;
}
