import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

interface BrandMarkProps {
  onClick?: () => void;
  inverted?: boolean;
  compactOnMobile?: boolean;
  logoLightUrl?: string;
  logoDarkUrl?: string;
}

function isSafeLogoSrc(raw?: string): boolean {
  const val = String(raw || '').trim();
  if (!val) return false;
  return /^(https?:\/\/|\/[^/]|data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,)/i.test(val);
}

export function BrandMark({
  onClick,
  inverted = false,
  compactOnMobile = false,
  logoLightUrl,
  logoDarkUrl,
}: BrandMarkProps) {
  const { platformSettings } = useAuth();
  const { isDark } = useTheme();
  const [imgError, setImgError] = useState(false);

  const effectiveLight = (logoLightUrl ?? platformSettings?.logoLightUrl ?? '').trim();
  const effectiveDark = (logoDarkUrl ?? platformSettings?.logoDarkUrl ?? '').trim();
  const preferredUrl = inverted || isDark ? effectiveDark || effectiveLight : effectiveLight || effectiveDark;
  const showCustomImage = isSafeLogoSrc(preferredUrl) && !imgError;

  useEffect(() => {
    setImgError(false);
  }, [preferredUrl]);

  const content = showCustomImage ? (
    <span className="inline-flex items-center whitespace-nowrap shrink-0">
      <img
        src={preferredUrl}
        alt={platformSettings?.siteName || 'SHORTLINKU'}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={
          compactOnMobile
            ? 'h-7 sm:h-8 w-auto max-w-[140px] sm:max-w-[170px] object-contain'
            : 'h-8 w-auto max-w-[180px] object-contain'
        }
      />
    </span>
  ) : (
    <span
      className={`inline-flex items-center whitespace-nowrap shrink-0 ${
        compactOnMobile ? 'gap-1.5 sm:gap-2.5' : 'gap-2.5'
      }`}
    >
      <svg
        width="30"
        height="30"
        viewBox="0 0 30 30"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 drop-shadow-[0_4px_10px_rgba(37,99,235,0.28)] ${
          compactOnMobile ? 'w-6 h-6 sm:w-[30px] sm:h-[30px]' : ''
        }`}
      >
        <defs>
          <linearGradient id="shortlinku_brand_grad" x1="0" y1="0" x2="30" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--sl-primary, #2563EB)' }} />
            <stop offset="60%" style={{ stopColor: 'var(--sl-accent, #3B82F6)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--sl-secondary, #7C3AED)' }} />
          </linearGradient>
        </defs>
        <rect width="30" height="30" rx="8" fill="url(#shortlinku_brand_grad)" />
        <path
          d="M12.2 17.8L17.8 12.2M14.4 9.1L16.2 7.3C18.0 5.5 20.9 5.5 22.7 7.3C24.5 9.1 24.5 12.0 22.7 13.8L20.9 15.6M15.6 20.9L13.8 22.7C12.0 24.5 9.1 24.5 7.3 22.7C5.5 20.9 5.5 18.0 7.3 16.2L9.1 14.4"
          stroke="var(--sl-primary-contrast, #FFFFFF)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
      <span
        className={`notranslate font-display font-extrabold tracking-tight ${
          compactOnMobile ? 'text-sm min-[390px]:text-[15px] sm:text-lg' : 'text-lg'
        } ${inverted ? 'text-white' : 'text-slate-900 dark:text-white'}`}
      >
        SHORT<span style={{ color: 'var(--sl-primary, #2563EB)' }}>LINKU</span>
      </span>
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded-lg cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return content;
}
