import React from 'react';
import { BrandMark } from './BrandMark';
import { LanguageMenu } from './LanguageMenu';

interface PublicFooterProps {
  siteName?: string;
  contactEmail?: string;
  activeView?: string;
  customFooterHtml?: string;
  showLanguageSwitcher?: boolean;
  onNavigate: (view: any, subPath?: string) => void;
}

function sanitizeFooterHtml(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<(iframe|object|embed|form)[\s\S]*?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(['"])\s*(javascript:|data:text\/html)[^'"]*\2/gi, '$1="#"');
}

export function PublicFooter({
  siteName = 'SHORTLINKU',
  contactEmail,
  activeView,
  customFooterHtml,
  showLanguageSwitcher = true,
  onNavigate,
}: PublicFooterProps) {
  const platformLinks = [
    { view: 'publisher', href: '/for-publishers', label: 'Publisher' },
    { view: 'advertiser_public', href: '/advertiser', label: 'Advertiser' },
    { view: 'features', href: '/features', label: 'Features' },
    { view: 'pricing', href: '/pricing', label: 'Pricing' },
    { view: 'articles', href: '/artikel', label: 'Artikel' },
    { view: 'payment-proofs', href: '/bukti-pembayaran', label: 'Bukti Pembayaran' },
  ];

  const supportLinks = [
    { view: 'help', href: '/pusat-bantuan', label: 'Pusat Bantuan' },
    { view: 'docs', href: '/docs', label: 'Docs & API' },
    { view: 'contact', href: '/contact', label: 'Contact' },
    { view: 'terms', href: '/terms', label: 'Terms' },
    { view: 'privacy', href: '/privacy', label: 'Privacy' },
  ];

  return (
    <footer className="sl-footer bg-[#0F172A] text-slate-300 border-t border-slate-800 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 sm:py-9">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 md:gap-10">
          {/* Brand Summary */}
          <div className="space-y-2.5 max-w-xs">
            <BrandMark inverted onClick={() => onNavigate('landing')} />
            <p className="text-xs text-slate-400 leading-relaxed">
              Platform URL Shortener, Direct Link, dan jaringan periklanan digital yang transparan serta terukur.
            </p>
            {contactEmail && (
              <p className="text-xs text-slate-400 font-mono truncate">{contactEmail}</p>
            )}
          </div>

          {/* Concise 2-Column Navigation */}
          <div className="grid grid-cols-2 gap-8 sm:gap-12">
            <div className="space-y-2">
              <p className="text-xs font-bold text-white">Platform</p>
              <ul className="space-y-1 text-xs">
                {platformLinks.map((item) => (
                  <li key={item.view}>
                    <a
                      href={item.href}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(item.view);
                      }}
                      className={`py-1 inline-flex items-center whitespace-nowrap transition-colors cursor-pointer ${
                        activeView === item.view
                          ? 'text-white font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-white">Bantuan &amp; Legal</p>
              <ul className="space-y-1 text-xs">
                {supportLinks.map((item) => (
                  <li key={item.view}>
                    <a
                      href={item.href}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(item.view);
                      }}
                      className={`py-1 inline-flex items-center whitespace-nowrap transition-colors cursor-pointer ${
                        activeView === item.view
                          ? 'text-white font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {customFooterHtml && (
          <div className="mt-6 pt-5 border-t border-slate-800/80">
            <div dangerouslySetInnerHTML={{ __html: sanitizeFooterHtml(customFooterHtml) }} />
          </div>
        )}

        <div className="mt-6 pt-5 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400 text-center sm:text-left">
          <span>
            &copy; {new Date().getFullYear()} <span className="notranslate">{siteName}</span>. Seluruh hak cipta dilindungi.
          </span>
          {showLanguageSwitcher && <LanguageMenu variant="footer" />}
        </div>
      </div>
    </footer>
  );
}
