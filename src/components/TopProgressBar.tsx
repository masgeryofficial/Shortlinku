import React, { useEffect, useRef, useState } from 'react';

interface TopProgressBarProps {
  /** Key representing the active route/view/tab to trigger smooth transition progress */
  routeKey: string;
  /** Optional explicit loading indicator from async data or auth checks */
  isLoading?: boolean;
}

export function TopProgressBar({ routeKey, isLoading = false }: TopProgressBarProps) {
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const prevRouteRef = useRef<string>(routeKey);
  const timerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (isLoading) {
      clearTimers();
      setVisible(true);
      setProgress((p) => (p < 25 ? 28 : p));
      timerRef.current = window.setInterval(() => {
        setProgress((prev) => {
          if (prev >= 88) return prev;
          const step = Math.max(1.5, (90 - prev) * 0.14);
          return Math.min(88, Number((prev + step).toFixed(1)));
        });
      }, 140);
      return () => clearTimers();
    }

    if (visible) {
      clearTimers();
      setProgress(100);
      hideTimerRef.current = window.setTimeout(() => {
        setVisible(false);
        setProgress(0);
      }, 280);
    }
    return () => clearTimers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading]);

  useEffect(() => {
    if (prevRouteRef.current === routeKey) return;
    prevRouteRef.current = routeKey;

    clearTimers();
    setVisible(true);
    setProgress(24);

    const t1 = window.setTimeout(() => {
      setProgress((prev) => Math.max(prev, 68));
    }, 90);
    const t2 = window.setTimeout(() => {
      if (!isLoading) setProgress(100);
    }, 240);
    hideTimerRef.current = window.setTimeout(() => {
      if (!isLoading) {
        setVisible(false);
        setProgress(0);
      }
    }, 520);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      clearTimers();
    };
  }, [routeKey, isLoading]);

  if (!visible && progress === 0) return null;

  return (
    <div
      role="progressbar"
      aria-label="Memuat halaman"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      className="fixed top-0 left-0 right-0 z-[9999] h-[3px] pointer-events-none bg-transparent"
    >
      <div
        className="h-full sl-progress-bar bg-gradient-to-r from-blue-600 via-blue-500 to-violet-600 shadow-[0_0_10px_rgba(37,99,235,0.65)] transition-[width,opacity] duration-200 ease-out"
        style={{
          width: `${progress}%`,
          opacity: progress >= 100 ? 0 : 1,
        }}
      />
    </div>
  );
}
