import { Film, Tv } from 'lucide-react';
import { useEffect, useState } from 'react';

interface MediaPosterProps {
  src?: string;
  secondarySrc?: string;
  fallbackAsset?: string;
  title: string;
  mediaType?: 'movie' | 'series';
  className?: string;
  priorityBadge?: string;
}

export function MediaPoster({
  src,
  secondarySrc,
  fallbackAsset,
  title,
  mediaType = 'movie',
  className = '',
  priorityBadge,
}: MediaPosterProps) {
  const [failedPrimary, setFailedPrimary] = useState(false);
  const [failedSecondary, setFailedSecondary] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);

  useEffect(() => {
    setFailedPrimary(false);
    setFailedSecondary(false);
    setFailedFallback(false);
  }, [src, secondarySrc, fallbackAsset]);

  const activeSrc =
    !failedPrimary && src
      ? src
      : !failedSecondary && secondarySrc
        ? secondarySrc
        : !failedFallback && fallbackAsset
          ? fallbackAsset
          : '';

  return (
    <div className={`relative overflow-hidden bg-[#18181d] ${className}`}>
      {activeSrc ? (
        <img
          src={activeSrc}
          alt={title}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => {
            if (!failedPrimary && src) {
              setFailedPrimary(true);
            } else if (!failedSecondary && secondarySrc) {
              setFailedSecondary(true);
            } else {
              setFailedFallback(true);
            }
          }}
          className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-5 bg-gradient-to-br from-[#18181d] via-[#121216] to-[#0a0a0c] text-center">
          <div className="w-10 h-10 rounded-full border border-[#f4f1ea]/15 flex items-center justify-center mb-3 text-[#a19d94]">
            {mediaType === 'series' ? <Tv className="w-5 h-5" /> : <Film className="w-5 h-5" />}
          </div>
          <p className="font-editorial text-base text-[#f4f1ea] line-clamp-2 leading-snug">
            {title}
          </p>
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent"
      />
      {priorityBadge ? (
        <span className="absolute top-3 left-3 text-xs font-mono-tabular tracking-wider uppercase text-[#f4f1ea] bg-black/75 px-2 py-1 border border-[#f4f1ea]/15 rounded">
          {priorityBadge}
        </span>
      ) : null}
    </div>
  );
}
