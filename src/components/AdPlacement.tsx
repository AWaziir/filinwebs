import { useEffect, useRef } from 'react';

export type AdSlotVariant = 'leaderboard' | 'in-article' | 'sidebar';

interface AdPlacementProps {
  variant: AdSlotVariant;
  slotId?: string;
  className?: string;
}

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

const SLOT_DIMENSIONS: Record<
  AdSlotVariant,
  { label: string; containerClass: string }
> = {
  leaderboard: {
    label: 'Advertisement',
    containerClass: 'min-h-[96px] w-full',
  },
  'in-article': {
    label: 'Advertisement',
    containerClass: 'min-h-[120px] w-full',
  },
  sidebar: {
    label: 'Advertisement',
    containerClass: 'min-h-[260px] w-full',
  },
};

export function ensureAdSenseScript(clientId: string) {
  if (!clientId || typeof document === 'undefined') return;
  const existing = document.querySelector<HTMLScriptElement>(
    'script[data-cinepulse-adsense="true"]'
  );
  if (existing) return;
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
    clientId
  )}`;
  script.crossOrigin = 'anonymous';
  script.dataset.cinepulseAdsense = 'true';
  document.head.appendChild(script);
}

export function AdPlacement({
  variant,
  slotId,
  className = '',
}: AdPlacementProps) {
  const adsenseClient = import.meta.env.VITE_ADSENSE_CLIENT_ID as string | undefined;
  const resolvedSlotId =
    slotId ||
    (variant === 'leaderboard'
      ? (import.meta.env.VITE_ADSENSE_SLOT_LEADERBOARD as string | undefined)
      : variant === 'in-article'
        ? (import.meta.env.VITE_ADSENSE_SLOT_IN_ARTICLE as string | undefined)
        : (import.meta.env.VITE_ADSENSE_SLOT_SIDEBAR as string | undefined));

  const insRef = useRef<HTMLModElement | null>(null);
  const pushedRef = useRef(false);
  const spec = SLOT_DIMENSIONS[variant];

  useEffect(() => {
    if (!adsenseClient) return;
    ensureAdSenseScript(adsenseClient);
    if (!resolvedSlotId || !insRef.current || pushedRef.current) return;
    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {
      // AdSense script still loading or slot already filled
    }
  }, [adsenseClient, resolvedSlotId]);

  // Do not render empty placeholder boxes before AdSense credentials are configured
  // (keeps pages 100% clean for Google AdSense editorial review).
  if (!adsenseClient || !resolvedSlotId) {
    return null;
  }

  return (
    <aside
      aria-label="Advertisement"
      data-ad-variant={variant}
      className={`my-6 ${className}`}
    >
      <div className="text-[11px] font-mono-tabular uppercase tracking-widest text-[#a19d94]/70 mb-1.5 px-1">
        <span>{spec.label}</span>
      </div>

      <div
        className={`bg-[#121216] border border-[#f4f1ea]/10 rounded-lg overflow-hidden flex items-center justify-center ${spec.containerClass}`}
      >
        <ins
          ref={insRef}
          className="adsbygoogle block w-full"
          data-ad-client={adsenseClient}
          data-ad-slot={resolvedSlotId}
          data-ad-format={variant === 'in-article' ? 'fluid' : 'auto'}
          data-ad-layout={variant === 'in-article' ? 'in-article' : undefined}
          data-full-width-responsive="true"
        />
      </div>
    </aside>
  );
}
