'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Reveal } from './Reveal';
import { FeatureMediaFrame } from './FeatureMediaFrame';

const VB_W = 1200;
const VB_H = 340;
const CHAIN = [1, 2, 3, 4, 5] as const;

const CHAIN_IMAGES = [
  '/Dashboardsupplier1.png',
  '/Dashboardorders10.png',
  '/Dashboardoffers.png',
  '/Dashboardmarketplace6.png',
  '/Dashboardsalesmanager.png',
] as const;

const MARKETPLACE_IMAGES = [
  '/Dashboardmarketplace6.png',
  '/Dashboardmarketplace8.png',
] as const;

const CHAIN_IMAGE_SIZES = [
  { width: 691, height: 422 }, // Supplier
  { width: 713, height: 598 }, // Orders
  { width: 648, height: 307 }, // Offers
  { width: 1001, height: 2048 }, // Marketplace
  { width: 467, height: 230 }, // Sales
] as const;

const MARKETPLACE_IMAGE_SIZES = [
  { width: 1001, height: 2048 },
  { width: 1000, height: 2048 },
] as const;

type Stop = { x: number; y: number; label: 'above' | 'below' };

/** Stations sit on flat stretches. Curves between them keep the van on a road. */
const STOPS: Stop[] = [
  { x: 108, y: 257, label: 'below' },
  { x: 350, y: 155, label: 'above' },
  { x: 592, y: 268, label: 'below' },
  { x: 834, y: 148, label: 'above' },
  { x: 1076, y: 250, label: 'below' },
];

const HALF = 70;

function buildRoute(stops: readonly Stop[]): string {
  const first = stops[0];
  let d = `M 0 ${first.y} H ${first.x + HALF}`;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const x1 = a.x + HALF;
    const x2 = b.x - HALF;
    const handle = Math.min(40, (x2 - x1) * 0.38);
    d += ` C ${x1 + handle} ${a.y}, ${x2 - handle} ${b.y}, ${x2} ${b.y}`;
    d += ` H ${b.x + HALF}`;
  }
  d += ` H ${VB_W}`;
  return d;
}

const ROUTE = buildRoute(STOPS);

type Phase =
  | { kind: 'dwell'; station: number; until: number }
  | { kind: 'travel'; from: number; to: number; station: number; started: number; duration: number; dwellAfter: number }
  | { kind: 'reset'; from: number; started: number };

const DWELL_MS = 2100;
const CLICK_DWELL_MS = 4600;

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
}

function nearestLength(path: SVGPathElement, x: number, y: number) {
  const total = path.getTotalLength();
  let best = 0;
  let bestDist = Infinity;
  const steps = 700;
  for (let i = 0; i <= steps; i++) {
    const d = (total * i) / steps;
    const p = path.getPointAtLength(d);
    const dist = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

export function SupplyChainSection() {
  const t = useTranslations('landing');
  const rawId = useId().replace(/:/g, '');
  const glowId = `route-glow-${rawId}`;
  const routeFadeId = `route-fade-${rawId}`;
  const pathRef = useRef<SVGPathElement>(null);
  const commandRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const inViewRef = useRef(true);
  const sectionRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [pose, setPose] = useState({
    x: STOPS[0].x,
    y: STOPS[0].y,
    opacity: 1,
    traveled: 0,
    length: 0,
  });
  const poseRef = useRef(pose);
  const aliveRef = useRef(true);
  const activeRef = useRef(0);

  const setActiveStation = (index: number) => {
    if (activeRef.current === index) return;
    activeRef.current = index;
    setActive(index);
  };

  const paint = (traveled: number, opacity: number) => {
    const path = pathRef.current;
    if (!path || !aliveRef.current) return;
    const total = path.getTotalLength();
    const d = Math.max(0, Math.min(traveled, total));
    const p = path.getPointAtLength(d);
    const prev = poseRef.current;
    if (
      prev.length === total &&
      prev.opacity === opacity &&
      Math.abs(prev.x - p.x) < 0.35 &&
      Math.abs(prev.y - p.y) < 0.35
    ) {
      return;
    }
    const next = { x: p.x, y: p.y, opacity, traveled: d, length: total };
    poseRef.current = next;
    setPose(next);
  };

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduceMotion(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        inViewRef.current = Boolean(entry?.isIntersecting);
      },
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const path = pathRef.current;
    aliveRef.current = true;
    if (!path) return;
    const stops = STOPS.map((stop) => nearestLength(path, stop.x, stop.y));
    let progress = stops[0] ?? 0;
    paint(progress, 1);

    if (reduceMotion) {
      const jump = (index: number) => {
        progress = stops[index] ?? progress;
        setActiveStation(index);
        paint(progress, 1);
      };
      jump(activeRef.current);
      const poll = window.setInterval(() => {
        if (commandRef.current == null) return;
        const index = commandRef.current;
        commandRef.current = null;
        jump(index);
      }, 80);
      return () => {
        aliveRef.current = false;
        window.clearInterval(poll);
      };
    }

    let phase: Phase = { kind: 'dwell', station: activeRef.current, until: performance.now() + DWELL_MS };
    progress = stops[phase.station] ?? progress;
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = now - last;
      last = now;

      if (commandRef.current != null) {
        const index = commandRef.current;
        commandRef.current = null;
        const to = stops[index] ?? progress;
        phase = {
          kind: 'travel',
          from: progress,
          to,
          station: index,
          started: now,
          duration: Math.max(520, Math.abs(to - progress) * 1.7),
          dwellAfter: CLICK_DWELL_MS,
        };
      }

      if (!inViewRef.current) {
        if (phase.kind === 'dwell') phase.until += dt;
        else phase.started += dt;
        raf = window.requestAnimationFrame(frame);
        return;
      }

      if (phase.kind === 'dwell') {
        progress = stops[phase.station] ?? progress;
        setActiveStation(phase.station);
        paint(progress, 1);
        if (pausedRef.current) phase.until = now + 500;
        else if (now >= phase.until) {
          const next = phase.station + 1;
          if (next >= stops.length) {
            phase = { kind: 'reset', from: progress, started: now };
          } else {
            const to = stops[next] ?? progress;
            phase = {
              kind: 'travel',
              from: progress,
              to,
              station: next,
              started: now,
              duration: Math.max(880, Math.abs(to - progress) * 3.1),
              dwellAfter: DWELL_MS,
            };
          }
        }
      } else if (phase.kind === 'travel') {
        const t = Math.min(1, (now - phase.started) / phase.duration);
        progress = phase.from + (phase.to - phase.from) * easeInOut(t);
        setActiveStation(phase.station);
        paint(progress, 1);
        if (t >= 1) {
          phase = { kind: 'dwell', station: phase.station, until: now + phase.dwellAfter };
        }
      } else {
        const t = Math.min(1, (now - phase.started) / 420);
        paint(phase.from, 1 - t);
        if (t >= 1) {
          progress = stops[0] ?? 0;
          setActiveStation(0);
          paint(progress, 1);
          phase = { kind: 'dwell', station: 0, until: now + DWELL_MS };
        }
      }

      raf = window.requestAnimationFrame(frame);
    };

    raf = window.requestAnimationFrame(frame);
    return () => {
      aliveRef.current = false;
      window.cancelAnimationFrame(raf);
    };
  }, [reduceMotion]);

  const goTo = (index: number) => {
    commandRef.current = index;
    setActiveStation(index);
    if (reduceMotion) {
      const path = pathRef.current;
      if (!path) return;
      const stop = nearestLength(path, STOPS[index].x, STOPS[index].y);
      paint(stop, 1);
    }
  };

  const hold = (held: boolean) => {
    pausedRef.current = held;
  };

  return (
    <section
      ref={sectionRef}
      id="platform"
      data-build="2"
      className="relative overflow-hidden border-y border-gray-200 bg-[#f7f9fc] py-16 text-gray-900 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="grid max-w-7xl grid-cols-1 items-start gap-5 md:grid-cols-[1.15fr_0.85fr] md:gap-16">
          <h2 className="mt-0 text-3xl font-bold leading-tight tracking-tight text-gray-900 sm:text-4xl lg:text-[2.75rem]">
            {t('platformMessage.title')}
          </h2>
          <p className="mt-0 max-w-2xl text-base leading-relaxed text-gray-600 sm:text-lg md:pt-2">
            {t('platformMessage.subtitle')}
          </p>
        </Reveal>

        <div className="relative left-1/2 -mt-10 w-screen -translate-x-1/2">
          <div
            className="overflow-x-auto pb-1 md:overflow-hidden"
            onMouseEnter={() => hold(true)}
            onMouseLeave={() => hold(false)}
            onFocusCapture={() => hold(true)}
            onBlurCapture={(event) => {
              const next = event.relatedTarget;
              if (next instanceof Node && event.currentTarget.contains(next)) return;
              hold(false);
            }}
          >
            <div className="relative min-w-[880px] md:min-w-0 md:w-full" style={{ aspectRatio: `${VB_W} / ${VB_H}` }}>
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage: 'radial-gradient(rgba(100,116,139,0.16) 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                  maskImage: 'radial-gradient(ellipse at center, black 42%, transparent 80%)',
                  WebkitMaskImage: 'radial-gradient(ellipse at center, black 42%, transparent 80%)',
                }}
              />
              <svg
                viewBox={`0 0 ${VB_W} ${VB_H}`}
                className="absolute inset-0 h-full w-full"
                role="group"
                aria-label={t('platformMessage.mapLabel')}
              >
                <defs>
                  <filter id={glowId} x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="3.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <linearGradient id={`${routeFadeId}-gradient`} x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="white" stopOpacity="0" />
                    <stop offset="8%" stopColor="white" stopOpacity="1" />
                    <stop offset="92%" stopColor="white" stopOpacity="1" />
                    <stop offset="100%" stopColor="white" stopOpacity="0" />
                  </linearGradient>
                  <mask id={routeFadeId} maskUnits="userSpaceOnUse" x="0" y="0" width={VB_W} height={VB_H}>
                    <rect x="0" y="0" width={VB_W} height={VB_H} fill={`url(#${routeFadeId}-gradient)`} />
                  </mask>
                </defs>
                <path d={ROUTE} fill="none" stroke="rgba(10,97,215,0.12)" strokeWidth="10" strokeLinecap="round" mask={`url(#${routeFadeId})`} />
                <path
                  d={ROUTE}
                  fill="none"
                  mask={`url(#${routeFadeId})`}
                  stroke="rgba(100,116,139,0.45)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {pose.length > 0 ? (
                  <path
                    d={ROUTE}
                    fill="none"
                    mask={`url(#${routeFadeId})`}
                    stroke="#0a61d7"
                    strokeWidth="2.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={`${pose.length} ${pose.length}`}
                    strokeDashoffset={pose.length - pose.traveled}
                    filter={`url(#${glowId})`}
                  />
                ) : null}
                <path ref={pathRef} d={ROUTE} fill="none" stroke="none" />

                {STOPS.map((stop, index) => {
                  const on = index === active;
                  const passed = index < active;
                  return (
                    <g
                      key={stop.x}
                      transform={`translate(${stop.x} ${stop.y})`}
                      className="cursor-pointer outline-none"
                      role="button"
                      tabIndex={0}
                      aria-label={t(`platformMessage.chain.${CHAIN[index]}.station`)}
                      aria-pressed={on}
                      onClick={() => goTo(index)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          goTo(index);
                        }
                      }}
                    >
                      <rect x="-22" y="-22" width="44" height="44" rx="8" fill="transparent" />
                      {on ? <circle r="16" fill="#0a61d7" opacity="0.45" /> : null}
                      <rect
                        x="-8"
                        y="-8"
                        width="16"
                        height="16"
                        rx="2"
                        fill={on ? '#0a61d7' : '#ffffff'}
                        stroke={on ? '#dbeafe' : passed ? '#0a61d7' : '#cbd5e1'}
                        strokeWidth={on ? 1.6 : 1.2}
                      />
                    </g>
                  );
                })}


              </svg>

              {STOPS.map((stop, index) => {
                const n = CHAIN[index];
                const on = index === active;
                const above = stop.label === 'above';
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => goTo(index)}
                    aria-label={t(`platformMessage.chain.${n}.station`)}
                    className="absolute z-10 w-max max-w-[10.5rem] bg-transparent p-0 text-center"
                    style={{
                      left: `${(stop.x / VB_W) * 100}%`,
                      top: above
                        ? `${((stop.y - 24) / VB_H) * 100}%`
                        : `${((stop.y + 16) / VB_H) * 100}%`,
                      transform: above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
                    }}
                  >
                    <span
                      className={`block text-[10px] font-semibold tracking-[0.18em] ${on ? 'text-[#0a61d7]' : 'text-gray-500'}`}
                    >
                      {String(n).padStart(2, '0')}
                    </span>
                    <span
                      className={`mt-0.5 block text-[11px] font-semibold uppercase leading-snug tracking-[0.12em] ${
                        on ? 'text-gray-900' : 'text-gray-500'
                      }`}
                    >
                      {t(`platformMessage.chain.${n}.station`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mx-auto mt-2 w-full max-w-4xl">
          <div className="flex min-h-[320px] flex-col items-stretch gap-4 rounded-2xl border border-gray-200/80 bg-white/80 p-4 shadow-[0_16px_40px_-24px_rgba(15,23,42,0.24)] sm:flex-row sm:items-center sm:gap-8 sm:p-6">
            <FeatureMediaFrame
              key={active}
              framed={false}
              insetClass="p-2 sm:p-3"
              className="w-full shrink-0 animate-fade-in sm:w-[45%]"
              minHeightClass="h-[200px] sm:h-[300px]"
            >
              {active === 3 ? (
                <div className="absolute inset-0 flex items-center justify-center gap-3 px-2 sm:gap-4 sm:px-3">
                  {MARKETPLACE_IMAGES.map((src, imageIndex) => (
                    <span
                      key={src}
                      className="inline-flex max-w-[48%] shrink-0 overflow-hidden rounded-xl border border-gray-200/90 bg-white p-0.5 shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)]"
                    >
                      <Image
                        src={src}
                        alt={`Marketplace preview ${imageIndex + 1}`}
                        width={MARKETPLACE_IMAGE_SIZES[imageIndex].width}
                        height={MARKETPLACE_IMAGE_SIZES[imageIndex].height}
                        quality={90}
                        className="block h-auto max-h-[170px] w-auto max-w-full object-contain sm:max-h-[270px]"
                        sizes="(min-width: 1024px) 180px, 42vw"
                      />
                    </span>
                  ))}
                </div>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center p-2 sm:p-3">
                  <span className="inline-flex max-w-full overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)]">
                    <Image
                      src={CHAIN_IMAGES[active]}
                      alt={`${t(`platformMessage.chain.${CHAIN[active]}.component`)} preview`}
                      width={CHAIN_IMAGE_SIZES[active].width}
                      height={CHAIN_IMAGE_SIZES[active].height}
                      quality={90}
                      priority
                      className="block h-auto max-h-[210px] w-auto max-w-full object-contain sm:max-h-[300px]"
                      sizes="(min-width: 1024px) 420px, 92vw"
                    />
                  </span>
                </div>
              )}
            </FeatureMediaFrame>
            <div key={`stage-copy-${active}`} className="min-w-0 flex-1 animate-fade-in">
              <p className="text-xs font-semibold tracking-[0.18em] text-[#0a61d7]">
                {String(CHAIN[active]).padStart(2, '0')} / {t(`platformMessage.chain.${CHAIN[active]}.station`)}
              </p>
              <h3 className="mt-3 text-xl font-bold leading-tight text-gray-900 sm:text-2xl">
                {t(`platformMessage.chain.${CHAIN[active]}.component`)} 
              </h3>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-gray-600 sm:text-base">
                {t(`platformMessage.chain.${CHAIN[active]}.desc`)}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
