import { useEffect, useState } from 'react';

interface CountdownClockProps {
  targetISO: string;
  compact?: boolean;
}

interface TimeRemaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
}

function computeRemaining(targetISO: string): TimeRemaining {
  const targetMs = Date.parse(targetISO);
  if (!Number.isFinite(targetMs)) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const diff = targetMs - Date.now();
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return { days, hours, minutes, seconds, expired: false };
}

function pad2(val: number): string {
  return String(val).padStart(2, '0');
}

export function CountdownClock({ targetISO, compact = false }: CountdownClockProps) {
  const [remaining, setRemaining] = useState<TimeRemaining>(() => computeRemaining(targetISO));

  useEffect(() => {
    setRemaining(computeRemaining(targetISO));
    const timer = window.setInterval(() => {
      setRemaining(computeRemaining(targetISO));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [targetISO]);

  if (remaining.expired) {
    return (
      <span className="font-mono-tabular text-xs font-medium text-[#f59e0b]">
        Now Streaming on Netflix
      </span>
    );
  }

  if (compact) {
    return (
      <span className="font-mono-tabular text-xs font-medium text-[#f59e0b]">
        {remaining.days}d {pad2(remaining.hours)}h {pad2(remaining.minutes)}m {pad2(remaining.seconds)}s
      </span>
    );
  }

  return (
    <div className="inline-flex items-center gap-3 font-mono-tabular">
      <div className="flex flex-col items-center">
        <span className="text-lg sm:text-xl font-semibold text-[#f4f1ea] leading-none">
          {pad2(remaining.days)}
        </span>
        <span className="text-[10px] uppercase tracking-wider text-[#a19d94] mt-1">Days</span>
      </div>
      <span className="text-[#a19d94]/50 text-sm">:</span>
      <div className="flex flex-col items-center">
        <span className="text-lg sm:text-xl font-semibold text-[#f4f1ea] leading-none">
          {pad2(remaining.hours)}
        </span>
        <span className="text-[10px] uppercase tracking-wider text-[#a19d94] mt-1">Hrs</span>
      </div>
      <span className="text-[#a19d94]/50 text-sm">:</span>
      <div className="flex flex-col items-center">
        <span className="text-lg sm:text-xl font-semibold text-[#f4f1ea] leading-none">
          {pad2(remaining.minutes)}
        </span>
        <span className="text-[10px] uppercase tracking-wider text-[#a19d94] mt-1">Min</span>
      </div>
      <span className="text-[#a19d94]/50 text-sm">:</span>
      <div className="flex flex-col items-center">
        <span className="text-lg sm:text-xl font-semibold text-[#e50914] leading-none">
          {pad2(remaining.seconds)}
        </span>
        <span className="text-[10px] uppercase tracking-wider text-[#a19d94] mt-1">Sec</span>
      </div>
    </div>
  );
}
