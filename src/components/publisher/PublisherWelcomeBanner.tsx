import React, { useEffect, useState } from 'react';
import { Settings } from 'lucide-react';

interface PublisherWelcomeBannerProps {
  fullName?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
  createdAt?: string | null;
  onOpenSettings?: () => void;
}

function formatMemberSince(rawDate?: string | null): string {
  const value = (rawDate || '').trim();
  if (!value) return 'Anggota terdaftar';
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return 'Anggota terdaftar';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(parsed);
  return `Anggota sejak ${formatted}`;
}

export function PublisherWelcomeBanner({
  fullName,
  username,
  avatarUrl,
  createdAt,
  onOpenSettings,
}: PublisherWelcomeBannerProps) {
  const cleanFullName = (fullName || '').trim();
  const cleanUsername = (username || '').trim();
  const displayName = cleanFullName || cleanUsername || 'Publisher';
  const cleanAvatarUrl = (avatarUrl || '').trim();
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [cleanAvatarUrl]);

  const avatarInitial = displayName.charAt(0).toUpperCase() || 'P';
  const memberSinceLabel = formatMemberSince(createdAt);

  return (
    <section
      data-sl-preserve-bg="true"
      aria-label="Profil Publisher Dashboard"
      className="relative w-full overflow-hidden rounded-2xl border border-[#BFDBFE] bg-gradient-to-r from-[#EFF6FF] via-[#E1EEFF] to-[#CEE3FF] shadow-[0_6px_22px_rgba(37,99,235,0.08)] p-4 sm:p-5 lg:p-6 min-h-[150px] md:min-h-[156px] lg:min-h-[172px] flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-5"
    >
      {/* Subtle Transparent World Map SVG Background */}
      <svg
        viewBox="0 0 960 280"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none select-none z-0 opacity-[0.18]"
      >
        <defs>
          <pattern id="sl_world_dots" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="3" cy="3" r="1.25" fill="#2563EB" fillOpacity="0.45" />
          </pattern>
        </defs>
        {/* Subtle grid dots across map */}
        <rect width="960" height="280" fill="url(#sl_world_dots)" opacity="0.22" />
        {/* Stylized World Continents */}
        {/* North America */}
        <path
          d="M84 54C108 38 158 34 196 44C214 49 235 66 226 84C218 98 196 102 184 118C173 132 178 148 164 156C146 165 122 146 108 134C92 120 72 96 76 74C78 64 78 58 84 54Z"
          fill="#3B82F6"
          fillOpacity="0.48"
        />
        {/* South America */}
        <path
          d="M192 162C210 156 238 168 248 188C258 208 244 236 226 254C214 266 202 262 196 244C190 226 178 202 182 182C184 172 184 165 192 162Z"
          fill="#2563EB"
          fillOpacity="0.42"
        />
        {/* Europe */}
        <path
          d="M410 46C438 36 478 38 504 52C516 58 518 76 502 86C484 96 452 98 430 92C412 88 398 72 402 58C404 52 406 48 410 46Z"
          fill="#3B82F6"
          fillOpacity="0.48"
        />
        {/* Africa */}
        <path
          d="M418 110C448 102 488 108 512 128C530 144 526 176 512 204C498 232 478 250 458 242C442 236 436 210 426 188C414 164 396 146 404 124C408 116 412 112 418 110Z"
          fill="#2563EB"
          fillOpacity="0.44"
        />
        {/* Asia */}
        <path
          d="M524 44C578 28 656 32 716 52C746 62 778 86 766 112C756 134 722 142 694 156C666 170 634 176 602 166C574 158 544 136 530 112C516 88 508 52 524 44Z"
          fill="#3B82F6"
          fillOpacity="0.50"
        />
        {/* Southeast Asia & Indonesia Archipelago */}
        <path
          d="M668 176C688 172 712 178 728 188C734 192 728 202 712 202C692 202 672 194 664 186C660 182 662 178 668 176Z"
          fill="#1D4ED8"
          fillOpacity="0.52"
        />
        {/* Australia */}
        <path
          d="M742 206C768 198 802 204 818 222C830 236 818 258 792 262C766 266 738 254 732 236C728 222 732 210 742 206Z"
          fill="#3B82F6"
          fillOpacity="0.46"
        />
        {/* Global Network Arcs */}
        <path
          d="M170 88C280 34 380 36 456 72M468 78C548 44 624 54 696 106M216 184C360 120 536 124 696 186"
          stroke="#2563EB"
          strokeWidth="1.4"
          strokeDasharray="4 4"
          strokeOpacity="0.45"
        />
        <circle cx="170" cy="88" r="3.5" fill="#1D4ED8" fillOpacity="0.65" />
        <circle cx="462" cy="74" r="3.5" fill="#1D4ED8" fillOpacity="0.65" />
        <circle cx="696" cy="106" r="3.5" fill="#1D4ED8" fillOpacity="0.65" />
        <circle cx="696" cy="186" r="4" fill="#1D4ED8" fillOpacity="0.7" />
      </svg>

      {/* Left Content Area: Dynamic Profile Header Card */}
      <div className="relative z-10 min-w-0 flex-1 max-w-xl">
        <div
          data-sl-preserve-bg="true"
          className="w-full rounded-xl bg-gradient-to-br from-[#1967D2] via-[#1967D2] to-[#1557B0] border border-blue-400/35 shadow-[0_6px_18px_rgba(25,103,210,0.22)] px-4 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3 sm:gap-4"
        >
          <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
            {cleanAvatarUrl && !avatarLoadError ? (
              <img
                src={cleanAvatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarLoadError(true)}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover border-2 border-white/35 bg-white/15 shrink-0"
              />
            ) : (
              <div
                aria-hidden="true"
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border-2 border-white/35 bg-white/20 text-white font-display text-lg sm:text-xl font-extrabold flex items-center justify-center shrink-0 select-none"
              >
                {avatarInitial}
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-0.5">
              <h1
                data-no-translate="true"
                className="font-display text-base sm:text-lg lg:text-[19px] font-bold text-white tracking-tight leading-snug break-words"
              >
                {displayName}
              </h1>
              <p
                data-no-translate="true"
                className="text-xs sm:text-[13px] font-medium text-blue-100/95 leading-snug"
              >
                {memberSinceLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Buka Pengaturan Akun Publisher"
            title="Pengaturan Akun"
            className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 active:bg-white/30 text-white inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-white"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Right Content Area: Analytics Laptop Illustration & SHORTLINKU Branding */}
      <div className="relative z-10 flex items-center justify-between sm:justify-end gap-3 sm:gap-4 pt-2 sm:pt-0 border-t border-[#BFDBFE]/70 sm:border-t-0 shrink-0">
        {/* Analytics Laptop / Dashboard SVG Illustration */}
        <svg
          viewBox="0 0 210 132"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="w-[116px] h-[74px] sm:w-[136px] sm:h-[86px] lg:w-[178px] lg:h-[112px] shrink-0 drop-shadow-[0_8px_18px_rgba(15,41,74,0.12)]"
        >
          {/* Soft floor shadow */}
          <ellipse cx="105" cy="122" rx="86" ry="6" fill="#1E3A8A" fillOpacity="0.14" />

          {/* Laptop Screen Lid */}
          <rect x="26" y="14" width="158" height="94" rx="9" fill="#0F294A" />
          <rect x="32" y="20" width="146" height="82" rx="5" fill="#F8FBFF" />

          {/* Top mini browser/dashboard bar */}
          <rect x="32" y="20" width="146" height="12" rx="5" fill="#E0EDFF" />
          <circle cx="40" cy="26" r="2" fill="#60A5FA" />
          <circle cx="47" cy="26" r="2" fill="#3B82F6" />
          <circle cx="54" cy="26" r="2" fill="#2563EB" />
          <rect x="132" y="23.5" width="38" height="5" rx="2.5" fill="#BFDBFE" />

          {/* Left mini KPI tiles inside screen */}
          <rect x="40" y="38" width="42" height="18" rx="3.5" fill="#EFF6FF" stroke="#BFDBFE" strokeWidth="1" />
          <rect x="45" y="43" width="18" height="3" rx="1.5" fill="#93C5FD" />
          <rect x="45" y="49" width="28" height="4" rx="2" fill="#1E3A8A" />

          <rect x="40" y="60" width="42" height="18" rx="3.5" fill="#EFF6FF" stroke="#BFDBFE" strokeWidth="1" />
          <rect x="45" y="65" width="22" height="3" rx="1.5" fill="#93C5FD" />
          <rect x="45" y="71" width="24" height="4" rx="2" fill="#2563EB" />

          <rect x="40" y="82" width="42" height="14" rx="3.5" fill="#DBEAFE" />
          <rect x="45" y="87" width="30" height="4" rx="2" fill="#1D4ED8" />

          {/* Right analytics chart canvas inside screen */}
          <rect x="88" y="38" width="82" height="58" rx="4.5" fill="#FFFFFF" stroke="#DBEAFE" strokeWidth="1" />
          {/* Chart grid lines */}
          <line x1="94" y1="54" x2="164" y2="54" stroke="#E2E8F0" strokeWidth="0.8" />
          <line x1="94" y1="68" x2="164" y2="68" stroke="#E2E8F0" strokeWidth="0.8" />
          <line x1="94" y1="82" x2="164" y2="82" stroke="#E2E8F0" strokeWidth="0.8" />

          {/* Analytics Bar Columns */}
          <rect x="97" y="70" width="8" height="18" rx="2" fill="#93C5FD" />
          <rect x="109" y="63" width="8" height="25" rx="2" fill="#60A5FA" />
          <rect x="121" y="57" width="8" height="31" rx="2" fill="#3B82F6" />
          <rect x="133" y="61" width="8" height="27" rx="2" fill="#2563EB" />
          <rect x="145" y="49" width="8" height="39" rx="2" fill="#1D4ED8" />
          <rect x="157" y="43" width="8" height="45" rx="2" fill="#0EA5E9" />

          {/* Rising Trend Line Graph */}
          <path
            d="M99 67L113 59L125 53L137 56L149 45L161 39"
            stroke="#0B2249"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="125" cy="53" r="2.6" fill="#FFFFFF" stroke="#2563EB" strokeWidth="1.6" />
          <circle cx="149" cy="45" r="2.6" fill="#FFFFFF" stroke="#2563EB" strokeWidth="1.6" />
          <circle cx="161" cy="39" r="3" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.5" />

          {/* Floating Growth Badge at Top-Right */}
          <rect x="148" y="6" width="46" height="20" rx="6" fill="#2563EB" />
          <path
            d="M156 18L161 13L165 16L172 10M172 10H168M172 10V14"
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="176" y="13.5" width="12" height="4" rx="2" fill="#BFDBFE" />

          {/* Laptop Keyboard Base */}
          <path
            d="M12 108H198L190 118C188.5 119.5 186.5 120 184 120H26C23.5 120 21.5 119.5 20 118L12 108Z"
            fill="#1E3A8A"
          />
          <rect x="86" y="110" width="38" height="3" rx="1.5" fill="#60A5FA" />
        </svg>

        {/* SHORTLINKU Right Branding Lockup */}
        <div className="flex flex-col items-end sm:items-center justify-center gap-1.5 bg-white/70 border border-[#BFDBFE] rounded-xl px-3 py-2 sm:px-3.5 sm:py-2.5 shadow-[0_4px_14px_rgba(37,99,235,0.08)]">
          <svg
            width="32"
            height="32"
            viewBox="0 0 30 30"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="w-7 h-7 lg:w-8 lg:h-8 shrink-0 drop-shadow-[0_4px_10px_rgba(37,99,235,0.25)]"
          >
            <defs>
              <linearGradient id="sl_banner_brand_grad" x1="0" y1="0" x2="30" y2="30" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="60%" stopColor="#3B82F6" />
                <stop offset="100%" stopColor="#4F46E5" />
              </linearGradient>
            </defs>
            <rect width="30" height="30" rx="8" fill="url(#sl_banner_brand_grad)" />
            <path
              d="M12.2 17.8L17.8 12.2M14.4 9.1L16.2 7.3C18.0 5.5 20.9 5.5 22.7 7.3C24.5 9.1 24.5 12.0 22.7 13.8L20.9 15.6M15.6 20.9L13.8 22.7C12.0 24.5 9.1 24.5 7.3 22.7C5.5 20.9 5.5 18.0 7.3 16.2L9.1 14.4"
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
          <span
            data-no-translate="true"
            className="notranslate font-display text-[11px] lg:text-xs font-extrabold tracking-tight text-[#0B2249] whitespace-nowrap"
          >
            SHORT<span className="text-[#2563EB]">LINKU</span>
          </span>
        </div>
      </div>
    </section>
  );
}
