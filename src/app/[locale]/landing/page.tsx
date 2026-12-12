'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Bell, Building2, MessageSquareText, Package, Target, ClipboardCheck, Lightbulb, BarChart3 } from 'lucide-react';
import { measurePerformance, trackScrollDepth, lazyLoadSection } from '@/utils/performance';
import { AuthDecorativeBackground } from '@/components/auth/AuthDecorativeBackground';
import { FeatureMediaFrame } from './FeatureMediaFrame';
import { Reveal } from './Reveal';
import { SupplyChainSection } from './SupplyChainSection';

function SalesMosaicImage({ src, alt, heightClass }: { src: string; alt: string; heightClass: string }) {
  return (
    <div className={`relative flex w-full items-center justify-center overflow-hidden rounded-xl ${heightClass}`}>
      <Image
        src={src}
        alt={alt}
        width={1400}
        height={850}
        quality={85}
        sizes="(min-width: 1024px) 650px, (min-width: 768px) 45vw, 90vw"
        className="relative z-10 block h-auto max-h-[82%] w-auto max-w-[84%] rounded-xl border border-white/60 bg-white object-contain shadow-[0_18px_40px_-20px_rgba(0,0,0,0.4)]"
      />
    </div>
  );
}

type SellingTab = 'clients' | 'products' | 'orders';
type AutomationsTab = 'workflows' | 'triggers' | 'control';

const SELLING_TABS: SellingTab[] = ['clients', 'products', 'orders'];
const AUTOMATIONS_TABS: AutomationsTab[] = ['workflows', 'triggers', 'control'];

const AUTOMATIONS_MEDIA: Partial<
  Record<
    AutomationsTab,
    { src: string; width: number; height: number; layout?: 'full' | 'bottomLeftStack' | 'triggersFork' }
  >
> = {
  workflows: { src: '/Dashboardautomations.png', width: 1552, height: 650, layout: 'full' },
  triggers: {
    src: '/Dashboardoffers.png',
    width: 487,
    height: 303,
    layout: 'triggersFork',
  },
  control: {
    src: '/Dashboardautomations1.png',
    width: 1140,
    height: 791,
    layout: 'bottomLeftStack',
  },
};

const HOW_IT_WORKS_2_LAPSE = [
  { src: '/Dashboardproducts2.png', width: 1507, height: 782 },
  { src: '/Dashboardorders1.png', width: 1490, height: 792 },
  { src: '/Dashboardclientbuyer1.png', width: 1488, height: 692 },
] as const;

function HowItWorksOpportunityLapse({ alt }: { alt: string }) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (HOW_IT_WORKS_2_LAPSE.length <= 1) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;

    const id = window.setInterval(() => {
      setActive((prev) => (prev + 1) % HOW_IT_WORKS_2_LAPSE.length);
    }, 3500);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="relative h-full min-h-[240px] w-full sm:min-h-[320px]">
      {HOW_IT_WORKS_2_LAPSE.map((image, index) => (
        <div
          key={image.src}
          className={`absolute inset-0 flex items-center justify-center p-2 sm:p-3 transition-opacity duration-700 ease-out ${
            index === active ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
          aria-hidden={index !== active}
        >
          <span className="inline-flex max-w-full overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)]">
            <Image
              src={image.src}
              alt={index === active ? alt : ''}
              width={image.width}
              height={image.height}
              quality={90}
              className="h-auto max-h-[240px] w-auto max-w-full object-contain sm:max-h-[320px]"
              sizes="(min-width: 1024px) 560px, 92vw"
              priority={index === 0}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

const usePerformanceTracking = () => {
  useEffect(() => {
    if (typeof window === 'undefined') return;
      const trackPerformance = () => {
        const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      if (navigation && window.gtag) {
          const loadTime = navigation.loadEventEnd - navigation.fetchStart;
            window.gtag('event', 'page_load_time', {
          custom_parameter: Math.round(loadTime),
        });
      }
    };
    if (document.readyState === 'complete') trackPerformance();
    else window.addEventListener('load', trackPerformance);
  }, []);
};

const trackConversion = (action: string, label?: string) => {
  if (typeof window !== 'undefined' && window.gtag) {
    window.gtag('event', action, {
      event_category: 'Landing Page',
      event_label: label,
      custom_parameter: new Date().toISOString(),
    });
  }
};

function ErrorBoundary({ children }: { children: React.ReactNode }) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const handleError = (error: ErrorEvent) => {
      setHasError(true);
      if (window.gtag) {
        window.gtag('event', 'exception', {
          description: error.message,
          fatal: false,
        });
      }
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  if (hasError) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-[#f7f9fc]">
        <div className="text-center px-4">
          <h2 className="text-2xl font-semibold text-gray-900 mb-3">
            Something went wrong
          </h2>
          <p className="text-gray-600 mb-6">Please refresh the page and try again.</p>
          <button 
            type="button"
            onClick={() => window.location.reload()} 
            className="bg-[#0a61d7] text-white px-6 py-2.5 rounded-xl hover:bg-[#084ba6] transition-colors"
          >
            Refresh page
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

function ImagePlaceholder({ label, className = '' }: { label: string; className?: string }) {
  return (
    <div
      className={`flex items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-gray-100/80 text-center px-6 ${className}`}
      role="img"
      aria-label={label}
    >
      <p className="text-sm text-gray-500 max-w-sm leading-relaxed">{label}</p>
    </div>
  );
}

function HeroStagger({
  children,
  delayMs,
  className = '',
}: {
  children: React.ReactNode;
  delayMs: number;
  className?: string;
}) {
  const [show, setShow] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReduceMotion(reduce);
    if (reduce) {
      setShow(true);
      return;
    }
    const id = window.setTimeout(() => setShow(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);

  return (
    <div
      className={className}
      style={{
        opacity: show ? 1 : 0,
        transform: show || reduceMotion ? 'translateY(0)' : 'translateY(16px)',
        transition: reduceMotion ? 'none' : 'opacity 0.55s ease, transform 0.55s ease',
      }}
    >
      {children}
    </div>
  );
}

type SellingMediaLayer = {
  src: string;
  width: number;
  height: number;
  className?: string;
};

function SellingDiagonalStack({
  alt,
  back,
  front,
  orientation = 'tl-br',
}: {
  alt: string;
  back: SellingMediaLayer;
  front: SellingMediaLayer;
  /** tl-br: back top-left → front bottom-right; tr-bl: mirrored */
  orientation?: 'tl-br' | 'tr-bl';
}) {
  const mirrored = orientation === 'tr-bl';

  return (
    <div className="relative mx-auto h-full w-full max-w-4xl">
      <div
        className={`absolute z-0 w-[68%] sm:w-[64%] animate-fade-in motion-reduce:animate-none ${
          mirrored ? 'right-[2%] top-[8%]' : 'left-[2%] top-[8%]'
        }`}
        style={{ animationDuration: '0.45s' }}
      >
        <div
          className={`rounded-xl border border-gray-200/90 bg-white p-1 overflow-hidden shadow-[0_16px_40px_-16px_rgba(15,23,42,0.32)] ${
            mirrored ? 'rotate-[5deg]' : '-rotate-[5deg]'
          }`}
        >
          <Image
            src={back.src}
            alt=""
            width={back.width}
            height={back.height}
            quality={90}
            className="w-full h-auto block rounded-lg"
            sizes="(min-width: 1024px) 640px, 70vw"
          />
        </div>
      </div>
      <div
        className={`absolute z-10 w-[72%] sm:w-[68%] animate-fade-in-up motion-reduce:animate-none ${
          mirrored ? 'left-[2%] bottom-[6%]' : 'right-[2%] bottom-[6%]'
        }`}
        style={{ animationDuration: '0.55s', animationDelay: '0.12s', opacity: 0 }}
      >
        <div
          className={`rounded-xl border border-gray-200/90 bg-white p-1 overflow-hidden shadow-[0_20px_48px_-14px_rgba(10,97,215,0.35)] ${
            mirrored ? '-rotate-[3deg]' : 'rotate-[3deg]'
          }`}
        >
          <Image
            src={front.src}
            alt={alt}
            width={front.width}
            height={front.height}
            quality={90}
            className="w-full h-auto block rounded-lg"
            sizes="(min-width: 1024px) 700px, 75vw"
          />
        </div>
      </div>
    </div>
  );
}

/** Product on top, two offers below with dotted connectors. */
function ProductsOffersFlow({ alt }: { alt: string }) {
                   return (
    <div className="relative mx-auto flex h-full w-full max-w-3xl items-center px-3 sm:px-6">
      <div className="flex w-full flex-col items-center">
        {/* Product — top center */}
        <div
          className="relative z-10 w-[52%] sm:w-[42%] rounded-xl border border-gray-200/90 bg-white p-1 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.28)] overflow-hidden animate-scale-in motion-reduce:animate-none"
          style={{ animationDuration: '0.5s' }}
        >
          <Image
            src="/Dashboardproducts3.png"
            alt={alt}
            width={735}
            height={602}
            quality={90}
            className="w-full h-auto block rounded-lg"
            sizes="(min-width: 1024px) 380px, 50vw"
          />
        </div>

        {/* Dotted Y-connectors */}
        <div
          className="relative z-0 h-9 w-full sm:h-11 animate-fade-in motion-reduce:animate-none"
          style={{ animationDuration: '0.4s', animationDelay: '0.15s', opacity: 0 }}
          aria-hidden
        >
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 400 56"
            preserveAspectRatio="none"
          >
            <path
              d="M200 0 V18 C200 18 100 28 100 56"
              fill="none"
              stroke="#94a3b8"
              strokeWidth="3"
              strokeDasharray="0 8"
              strokeLinecap="round"
            />
            <path
              d="M200 0 V18 C200 18 300 28 300 56"
              fill="none"
              stroke="#94a3b8"
              strokeWidth="3"
              strokeDasharray="0 8"
              strokeLinecap="round"
            />
          </svg>
        </div>

        {/* Offers — left & right with center gap. items-start keeps each white card as tall as its screenshot. */}
        <div className="relative z-10 mx-auto grid w-[82%] sm:w-[72%] grid-cols-2 items-start gap-6 sm:gap-12 lg:gap-16">
          <div
            className="w-fit max-w-full justify-self-end rounded-xl border border-gray-200/90 bg-white p-1 shadow-[0_14px_36px_-16px_rgba(10,97,215,0.28)] overflow-hidden animate-fade-in-left motion-reduce:animate-none"
            style={{ animationDuration: '0.5s', animationDelay: '0.22s', opacity: 0 }}
          >
            <Image
              src="/Dashboardoffers.png"
              alt=""
              width={648}
              height={307}
              quality={90}
              className="block h-auto w-auto max-w-full rounded-lg"
              sizes="(min-width: 1024px) 280px, 34vw"
            />
          </div>
          <div
            className="rounded-xl border border-gray-200/90 bg-white p-1 shadow-[0_14px_36px_-16px_rgba(10,97,215,0.28)] overflow-hidden animate-fade-in-right motion-reduce:animate-none"
            style={{ animationDuration: '0.5s', animationDelay: '0.28s', opacity: 0 }}
          >
            <Image
              src="/Dashboardoffers1.png"
              alt=""
              width={486}
              height={305}
              quality={90}
              className="w-full h-auto block rounded-lg"
              sizes="(min-width: 1024px) 280px, 34vw"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

const SELLING_MEDIA: Partial<
  Record<
    SellingTab,
    {
      back: SellingMediaLayer;
      front: SellingMediaLayer;
    }
  >
> = {
  clients: {
    back: { src: '/Dashboardclientbuyer1.png', width: 1488, height: 692 },
    front: { src: '/Dashboardclientbuyer.png', width: 1530, height: 642 },
  },
  orders: {
    back: { src: '/Dashboardorders1.png', width: 1490, height: 792 },
    front: { src: '/Dashboardorders2.png', width: 1530, height: 660 },
  },
};

function SellingSection() {
  const t = useTranslations('landing');
  const locale = useLocale();
  const items = [
    {
      key: 'clients',
      slug: 'clients',
      title: 'Manage Every Buyer Relationship',
      description: 'Keep retailer profiles, account statuses, and purchase histories connected in one place.',
      src: '/Dashboardclientbuyer1.png', width: 1488, height: 692,
    },
    {
      key: 'products',
      slug: 'products',
      title: 'Keep Your Product Catalog Sales-Ready',
      description: 'Manage product details, variants, stock, and pricing from a single connected catalog.',
      src: '/Dashboardproducts2.png', width: 1507, height: 782,
    },
    {
      key: 'offers',
      slug: 'offers',
      title: 'Create Per-Buyer Specific Offers',
      description: 'Set targeted rates and promotional terms for the retailers you choose, without changing your base catalog prices.',
      src: '/Dashboardoffers3.png', width: 648, height: 307,
    },
    {
      key: 'orders',
      slug: 'orders',
      title: 'Track Orders End to End',
      description: 'Follow wholesale orders from placement through payment and fulfillment, with every status in one workflow.',
      src: '/Dashboardorders1.png', width: 1490, height: 792,
    },
  ] as const;

  return (
    <section id="features" className="border-t border-gray-200 bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-9 max-w-3xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
            {t('features.selling.title')}
          </h2>
          <p className="mt-3 text-base sm:text-lg text-gray-600 leading-relaxed">
            {t('features.selling.subtitle')}
          </p>
        </Reveal>
        <div className="grid gap-5 md:grid-cols-2 md:gap-6">
          {items.map((item, index) => (
            <Reveal key={item.key} delayMs={index * 65}>
              <Link
                href={`/${locale}/landing/features/${item.slug}`}
                aria-label={`Explore ${item.title}`}
                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white transition-colors hover:border-[#0a61d7]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a61d7] focus-visible:ring-offset-2"
              >
                <div className="flex h-56 items-center justify-center overflow-hidden border-b border-gray-200 bg-[#f1f6ff] p-3 sm:h-64 lg:h-72 lg:p-4">
                  <Image
                    src={item.src}
                    alt={item.title}
                    width={item.width}
                    height={item.height}
                    quality={90}
                    className="block h-full w-full rounded-lg border border-gray-200 bg-white object-contain shadow-sm"
                    sizes="(min-width: 1280px) 600px, (min-width: 768px) 48vw, 94vw"
                  />
                </div>
                <div className="flex flex-1 flex-col px-5 py-5 sm:px-7 sm:py-6">
                  <span className="mb-3 text-xs font-semibold tracking-widest text-[#0a61d7]">{String(index + 1).padStart(2, '0')}</span>
                  <h3 className="text-xl font-bold tracking-tight text-gray-900">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600 sm:text-base">{item.description}</p>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function AutomationsTriggersForkFlow({ alt }: { alt: string }) {
  return (
    <div className="relative mx-auto flex h-full w-full max-w-4xl items-center justify-center px-4 py-4 sm:px-8">
      <div className="flex w-full flex-col items-center">
        {/* Laku icon */}
        <div
          className="relative z-10 flex h-14 w-14 items-center justify-center rounded-full border border-gray-200/90 bg-white shadow-[0_12px_28px_-14px_rgba(10,97,215,0.3)] animate-scale-in motion-reduce:animate-none sm:h-16 sm:w-16"
          style={{ animationDuration: '0.5s' }}
        >
          <Image src="/LakuAI.png" alt={alt} width={40} height={40} className="h-8 w-8 sm:h-9 sm:w-9" />
        </div>

        {/* Dotted stem — Laku → offers */}
        <div
          className="relative z-0 h-12 w-8 sm:h-14 animate-fade-in motion-reduce:animate-none"
          style={{ animationDuration: '0.4s', animationDelay: '0.1s', opacity: 0 }}
          aria-hidden
        >
          <svg className="h-full w-full" viewBox="0 0 32 56" fill="none" preserveAspectRatio="none">
            <path
              d="M16 0 V56"
              stroke="#94a3b8"
              strokeWidth="3"
              strokeDasharray="0 8"
              strokeLinecap="round"
            />
                      </svg>
                  </div>

        {/* Offers flanked by product examples */}
        <div className="relative z-10 flex w-full max-w-3xl items-center px-2 sm:px-6 lg:px-10">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-gray-200/90 bg-white p-2 shadow-[0_14px_36px_-16px_rgba(10,97,215,0.28)] animate-fade-in-left motion-reduce:animate-none sm:h-16 sm:w-16"
            style={{ animationDuration: '0.5s', animationDelay: '0.18s', opacity: 0 }}
          >
            <Image
              src="/Productexample.png"
              alt=""
              width={95}
              height={97}
              quality={90}
              className="h-9 w-9 object-contain sm:h-10 sm:w-10"
            />
                </div>

          <div
            className="mx-2 h-8 min-w-[2.5rem] flex-1 sm:mx-4 sm:min-w-[3.5rem] animate-fade-in motion-reduce:animate-none"
            style={{ animationDuration: '0.4s', animationDelay: '0.16s', opacity: 0 }}
            aria-hidden
          >
            <svg className="h-full w-full" viewBox="0 0 120 32" fill="none" preserveAspectRatio="none">
              <path
                d="M0 16 H120"
                stroke="#94a3b8"
                strokeWidth="3"
                strokeDasharray="0 8"
                strokeLinecap="round"
              />
            </svg>
            </div>

          <div
            className="w-[38%] max-w-[10.5rem] shrink-0 overflow-hidden rounded-xl border border-gray-200/90 bg-white p-1 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.28)] animate-fade-in-up motion-reduce:animate-none sm:w-[32%] sm:max-w-[11.5rem]"
            style={{ animationDuration: '0.55s', animationDelay: '0.12s', opacity: 0 }}
          >
                <Image
              src="/Dashboardoffers.png"
              alt=""
              width={487}
              height={303}
              quality={90}
              className="w-full h-auto block rounded-lg"
              sizes="(min-width: 1024px) 184px, 32vw"
                />
              </div>

          <div
            className="mx-2 h-8 min-w-[2.5rem] flex-1 sm:mx-4 sm:min-w-[3.5rem] animate-fade-in motion-reduce:animate-none"
            style={{ animationDuration: '0.4s', animationDelay: '0.16s', opacity: 0 }}
            aria-hidden
          >
            <svg className="h-full w-full" viewBox="0 0 120 32" fill="none" preserveAspectRatio="none">
              <path
                d="M0 16 H120"
                stroke="#94a3b8"
                strokeWidth="3"
                strokeDasharray="0 8"
                strokeLinecap="round"
              />
            </svg>
            </div>

          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-gray-200/90 bg-white p-2 shadow-[0_14px_36px_-16px_rgba(10,97,215,0.28)] animate-fade-in-right motion-reduce:animate-none sm:h-16 sm:w-16"
            style={{ animationDuration: '0.5s', animationDelay: '0.2s', opacity: 0 }}
          >
            <Image
              src="/Productexample1.png"
              alt=""
              width={92}
              height={93}
              quality={90}
              className="h-9 w-9 object-contain sm:h-10 sm:w-10"
            />
          </div>
        </div>

        {/* Dotted Y-connectors — offers → WhatsApp / Gmail */}
        <div
          className="relative z-0 h-12 w-full max-w-md sm:h-14 sm:max-w-lg animate-fade-in motion-reduce:animate-none"
          style={{ animationDuration: '0.4s', animationDelay: '0.22s', opacity: 0 }}
          aria-hidden
        >
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 400 64"
            preserveAspectRatio="none"
          >
            <path
              d="M200 0 V20 C200 20 80 32 80 64"
              fill="none"
              stroke="#94a3b8"
              strokeWidth="3"
              strokeDasharray="0 8"
              strokeLinecap="round"
            />
            <path
              d="M200 0 V20 C200 20 320 32 320 64"
              fill="none"
              stroke="#94a3b8"
              strokeWidth="3"
              strokeDasharray="0 8"
              strokeLinecap="round"
            />
          </svg>
          </div>

        {/* WhatsApp + Gmail — spread wider */}
        <div className="relative z-10 mx-auto grid w-[78%] max-w-md grid-cols-2 gap-12 sm:w-[70%] sm:max-w-lg sm:gap-20">
          <div
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-gray-200/90 bg-white shadow-[0_14px_36px_-16px_rgba(10,97,215,0.28)] animate-fade-in-left motion-reduce:animate-none sm:h-14 sm:w-14"
            style={{ animationDuration: '0.5s', animationDelay: '0.28s', opacity: 0 }}
          >
            <Image
              src="/Whatsappicon.png"
              alt="WhatsApp"
              width={48}
              height={48}
              quality={90}
              className="h-7 w-7 sm:h-8 sm:w-8"
            />
                </div>
          <div
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-gray-200/90 bg-white shadow-[0_14px_36px_-16px_rgba(10,97,215,0.28)] animate-fade-in-right motion-reduce:animate-none sm:h-14 sm:w-14"
            style={{ animationDuration: '0.5s', animationDelay: '0.32s', opacity: 0 }}
          >
            <Image
              src="/Gmailicon.png"
              alt="Gmail"
              width={48}
              height={48}
              quality={90}
              className="h-7 w-7 sm:h-8 sm:w-8"
            />
              </div>
            </div>
      </div>
    </div>
  );
}

function AutomationsBottomLeftStack({
  alt,
  src,
  width,
  height,
  cards,
}: {
  alt: string;
  src: string;
  width: number;
  height: number;
  cards: { key: string; label: string; icon: React.ReactNode }[];
}) {
  return (
    <div className="relative h-full w-full min-h-[inherit]">
      {/* Soft ghost — slight top-right offset, kept small */}
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-2 left-1 z-0 w-[88%] max-w-2xl sm:bottom-3 sm:left-2 sm:w-[84%] animate-fade-in motion-reduce:animate-none"
        style={{ animationDuration: '0.45s' }}
      >
        <div className="origin-bottom-left translate-x-3 -translate-y-3 overflow-hidden rounded-xl opacity-40 sm:translate-x-4 sm:-translate-y-4">
          <Image
            src={src}
            alt=""
            width={width}
            height={height}
            quality={60}
            className="w-full h-auto block"
            sizes="(min-width: 1024px) 720px, 88vw"
          />
                </div>
              </div>

      {/* Front image — enlarged */}
      <div
        className="absolute bottom-2 left-1 z-[2] w-[90%] max-w-2xl sm:bottom-3 sm:left-2 sm:w-[86%] animate-fade-in-up motion-reduce:animate-none"
        style={{ animationDuration: '0.55s', animationDelay: '0.06s', opacity: 0 }}
      >
        <Image
          src={src}
          alt={alt}
          width={width}
          height={height}
          quality={90}
          className="w-full h-auto rounded-xl block shadow-[0_16px_40px_-16px_rgba(10,97,215,0.28)]"
          sizes="(min-width: 1024px) 740px, 90vw"
        />
            </div>

      {/* Feature cards — overlap the right edge of the picture */}
      <div className="absolute left-[min(58%,calc(100%-15.5rem))] top-1/2 z-20 flex w-[min(100%,14.75rem)] -translate-y-1/2 flex-col gap-2 sm:left-[min(62%,calc(100%-16rem))] sm:w-[15.25rem] sm:gap-2.5">
        {cards.map((card, index) => (
          <div
            key={card.key}
            className="flex items-center gap-2.5 rounded-xl border border-white/90 bg-white/95 px-2.5 py-2 shadow-[0_12px_28px_-14px_rgba(15,23,42,0.35)] backdrop-blur-sm animate-fade-in-right motion-reduce:animate-none"
            style={{
              animationDuration: '0.5s',
              animationDelay: `${0.12 + index * 0.07}s`,
              opacity: 0,
            }}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0a61d7] text-white">
              {card.icon}
          </div>
            <span className="text-xs font-semibold leading-snug text-gray-900 sm:text-[13px]">
              {card.label}
            </span>
        </div>
        ))}
      </div>
    </div>
  );
}

function AutomationsSection() {
  const t = useTranslations('landing');
  const [active, setActive] = useState<AutomationsTab>('workflows');
  const media = AUTOMATIONS_MEDIA[active];
  const automationsStageClass = 'h-[500px] sm:h-[600px]';
  const controlCards = [
    {
      key: 'autoUpdateStock',
      label: t('features.automations.controlCards.autoUpdateStock'),
      icon: <Package className="h-4 w-4" strokeWidth={2.25} />,
    },
    {
      key: 'welcomeMessage',
      label: t('features.automations.controlCards.welcomeMessage'),
      icon: <MessageSquareText className="h-4 w-4" strokeWidth={2.25} />,
    },
    {
      key: 'distributorInfo',
      label: t('features.automations.controlCards.distributorInfo'),
      icon: <Building2 className="h-4 w-4" strokeWidth={2.25} />,
    },
    {
      key: 'autoUpdateOrderStatus',
      label: t('features.automations.controlCards.autoUpdateOrderStatus'),
      icon: <Bell className="h-4 w-4" strokeWidth={2.25} />,
    },
  ];

  return (
    <section id="automations" className="py-16 sm:py-20 bg-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-10 max-w-3xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
            {t('features.automations.title')}
            </h2>
          <p className="mt-3 text-base sm:text-lg text-gray-600 leading-relaxed">
            {t('features.automations.subtitle')}
          </p>
        </Reveal>

        <Reveal>
          <FeatureMediaFrame
            className="mb-10"
            framed={false}
            minHeightClass={automationsStageClass}
          >
            {media?.layout === 'bottomLeftStack' ? (
              <AutomationsBottomLeftStack
                key={active}
                alt={t(`features.automations.${active}.title`)}
                src={media.src}
                width={media.width}
                height={media.height}
                cards={controlCards}
              />
            ) : media?.layout === 'triggersFork' ? (
              <AutomationsTriggersForkFlow
                key={active}
                alt={t(`features.automations.${active}.title`)}
              />
            ) : media ? (
              <div
                key={active}
                className="flex h-full w-full items-center justify-center animate-fade-in motion-reduce:animate-none"
                style={{ animationDuration: '0.45s' }}
              >
                <div className="w-full overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)]">
                  <Image
                    src={media.src}
                    alt={t(`features.automations.${active}.title`)}
                    width={media.width}
                    height={media.height}
                    quality={90}
                    className="w-full h-auto block"
                    sizes="(min-width: 1024px) 1024px, 100vw"
                  />
                </div>
                </div>
            ) : (
              <ImagePlaceholder
                key={active}
                label={t(`features.automations.placeholders.${active}`)}
                className="min-h-[220px] sm:min-h-[320px] w-full border-0 bg-white/80 rounded-xl animate-fade-in motion-reduce:animate-none"
              />
            )}
          </FeatureMediaFrame>
        </Reveal>

        <Reveal>
          <div className="lakupak-feature-tabs grid md:grid-cols-3 gap-4 md:gap-5">
            {AUTOMATIONS_TABS.map((tab) => {
              const isActive = active === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActive(tab)}
                  className="text-left group"
                >
                  <div
                    className={`h-0.5 w-full mb-4 transition-colors ${
                      isActive ? 'bg-gray-900' : 'bg-gray-200 group-hover:bg-gray-300'
                    }`}
                  />
                  <h3
                    className={`text-base sm:text-lg font-bold leading-snug transition-colors ${
                      isActive ? 'text-gray-900' : 'text-gray-500'
                    }`}
                  >
                    {t(`features.automations.${tab}.title`)}
                  </h3>
                  <p
                    className={`mt-2 text-sm leading-relaxed transition-colors ${
                      isActive ? 'text-gray-600' : 'text-gray-400'
                    }`}
                  >
                    {t(`features.automations.${tab}.desc`)}
                  </p>
                </button>
              );
            })}
              </div>
        </Reveal>
      </div>
    </section>
  );
}

function FeatureBlock({
  id,
  titleKey,
  subtitleKey,
  points,
  tone = 'muted',
  media,
  mediaMinHeightClass = 'min-h-[280px] sm:min-h-[400px]',
}: {
  id: string;
  titleKey: string;
  subtitleKey: string;
  points: { titleKey: string; descKey: string }[];
  tone?: 'muted' | 'white';
  media?: React.ReactNode;
  mediaMinHeightClass?: string;
}) {
  const t = useTranslations('landing');

  return (
    <section id={id} className={`py-16 sm:py-20 ${tone === 'muted' ? 'bg-[#f7f9fc]' : 'bg-white'}`}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-10 max-w-3xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
            {t(titleKey)}
          </h2>
          <p className="mt-3 text-base sm:text-lg text-gray-600 leading-relaxed">{t(subtitleKey)}</p>
        </Reveal>

        {media ? (
          <Reveal>
            <FeatureMediaFrame className="mb-10" framed={false} minHeightClass={mediaMinHeightClass}>
              {media}
            </FeatureMediaFrame>
          </Reveal>
        ) : null}

        <Reveal>
          <div className={`lakupak-feature-points grid gap-4 md:gap-5 ${points.length > 3 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'}`}>
            {points.map((point) => (
              <div key={point.titleKey}>
                <h3 className="text-base sm:text-lg font-bold text-gray-900 leading-snug">
                  {t(point.titleKey)}
                </h3>
                <p className="mt-2 text-sm text-gray-600 leading-relaxed">{t(point.descKey)}</p>
                  </div>
                ))}
              </div>
        </Reveal>
      </div>
    </section>
  );
}

function SplitFeatureSection({
  id,
  titleKey,
  subtitleKey,
  placeholderKey,
  points,
  mediaPosition,
  tone = 'white',
  mediaStageClass = 'h-[420px] sm:h-[500px]',
}: {
  id: string;
  titleKey: string;
  subtitleKey: string;
  placeholderKey: string;
  points: {
    titleKey: string;
    descKey: string;
    image?: {
      src: string;
      width: number;
      height: number;
      /** phone = tall mobile shot; fill = use full media width */
      fit?: 'phone' | 'fill';
      /** Extra sizing classes for the image wrapper (e.g. smaller width). */
      className?: string;
    };
    /** Two images side by side with a circle-dotted connector between them. */
    images?: [{ src: string; width: number; height: number }, { src: string; width: number; height: number }];
  }[];
  mediaPosition: 'left' | 'right';
  tone?: 'muted' | 'white';
  /** Fixed stage height so tab switches don’t jump (same idea as selling section). */
  mediaStageClass?: string;
}) {
  const t = useTranslations('landing');
  const [activeIndex, setActiveIndex] = useState(0);
  const activePoint = points[activeIndex] ?? points[0];
  const activeImage = activePoint?.image;
  const activePair = activePoint?.images;
  const mediaKey = activePair
    ? `${activePair[0].src}-${activePair[1].src}`
    : activeImage?.src ?? 'placeholder';
  const isPhone =
    activeImage?.fit === 'phone' ||
    (!activeImage?.fit && activeImage != null && activeImage.height / activeImage.width > 1.4);

  const media = (
    <FeatureMediaFrame framed={false} minHeightClass={mediaStageClass}>
      {activePair ? (
        <div
          key={mediaKey}
          className="flex h-full w-full items-center justify-center gap-2 px-2 py-3 sm:gap-3 sm:px-3 animate-fade-in motion-reduce:animate-none"
          style={{ animationDuration: '0.45s' }}
        >
          <div className="w-[42%] max-w-[170px] sm:max-w-[200px] rounded-xl border border-gray-200/90 bg-white p-0.5 shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)] overflow-hidden">
            <Image
              src={activePair[0].src}
              alt={t(activePoint.titleKey)}
              width={activePair[0].width}
              height={activePair[0].height}
              quality={90}
              className="w-full h-auto block rounded-lg"
              sizes="200px"
            />
                  </div>
          <div className="h-8 w-8 shrink-0 sm:h-10 sm:w-12" aria-hidden>
            <svg className="h-full w-full" viewBox="0 0 80 40" preserveAspectRatio="none">
              <path
                d="M0 20 H80"
                fill="none"
                stroke="#94a3b8"
                strokeWidth="3"
                strokeDasharray="0 8"
                strokeLinecap="round"
              />
            </svg>
              </div>
          <div className="w-[42%] max-w-[170px] sm:max-w-[200px] rounded-xl border border-gray-200/90 bg-white p-0.5 shadow-[0_14px_36px_-16px_rgba(10,97,215,0.28)] overflow-hidden">
                  <Image
              src={activePair[1].src}
              alt=""
              width={activePair[1].width}
              height={activePair[1].height}
              quality={90}
              className="w-full h-auto block rounded-lg"
              sizes="200px"
                  />
                </div>
        </div>
      ) : activeImage ? (
        <div
          key={mediaKey}
          className="flex h-full w-full items-center justify-center animate-fade-in motion-reduce:animate-none"
          style={{ animationDuration: '0.45s' }}
        >
          <div
            className={
              isPhone
                ? `max-h-full w-auto rounded-2xl border border-gray-200/90 bg-white p-0.5 shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)] overflow-hidden ${activeImage.className ?? ''}`
                : `overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)] ${
                    activeImage.className ?? 'w-full'
                  }`
            }
          >
                  <Image
              src={activeImage.src}
              alt={t(activePoint.titleKey)}
              width={activeImage.width}
              height={activeImage.height}
              quality={90}
              loading="eager"
              className={
                isPhone
                  ? 'max-h-[360px] sm:max-h-[350px] w-auto h-auto object-contain block rounded-xl'
                  : 'w-full h-auto block'
              }
              style={isPhone ? { width: 'auto', height: 'auto' } : { height: 'auto' }}
              sizes="(min-width: 1024px) 560px, 100vw"
                  />
                </div>
              </div>
      ) : (
        <ImagePlaceholder
          label={t(placeholderKey)}
          className="min-h-[240px] sm:min-h-[300px] w-full border-0 bg-white rounded-none"
        />
      )}
    </FeatureMediaFrame>
  );

  const description = (
    <div>
      {points.map((point, index) => {
        const isActive = activeIndex === index;
        return (
          <button
            key={point.titleKey}
            type="button"
            onClick={() => setActiveIndex(index)}
            className={`w-full text-left py-5 border-b border-gray-200 last:border-b-0 transition-colors ${
              index === 0 ? 'pt-0' : ''
            }`}
          >
            <h3
              className={`text-lg font-bold leading-snug transition-colors ${
                isActive ? 'text-gray-900' : 'text-gray-400'
              }`}
            >
              {t(point.titleKey)}
            </h3>
            <p
              className={`mt-2 text-sm leading-relaxed transition-colors ${
                isActive ? 'text-gray-600' : 'text-gray-400'
              }`}
            >
              {t(point.descKey)}
            </p>
          </button>
        );
      })}
            </div>
  );

  return (
    <section id={id} className={`py-16 sm:py-20 ${tone === 'muted' ? 'bg-[#f7f9fc]' : 'bg-white'}`}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-10 max-w-3xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
            {t(titleKey)}
          </h2>
          <p className="mt-3 text-base sm:text-lg text-gray-600 leading-relaxed">{t(subtitleKey)}</p>
        </Reveal>

        <Reveal>
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-14 items-center">
            {mediaPosition === 'left' ? (
              <>
                {media}
                {description}
              </>
            ) : (
              <>
                {description}
                {media}
              </>
            )}
          </div>
        </Reveal>
        </div>
      </section>
  );
}

type MarketplaceStorefrontTab = 'web' | 'app';

const MARKETPLACE_STOREFRONT_TABS: MarketplaceStorefrontTab[] = ['web', 'app'];

const MARKETPLACE_WEB_TRIPLE = [
  { src: '/Dashboardmarketplace5.png', width: 787, height: 777 },
  { src: '/Dashboardmarketplace9.png', width: 1042, height: 721 },
  { src: '/Dashboardmarketplace10.png', width: 830, height: 756 },
] as const;

const MARKETPLACE_APP_PHONES = [
  { src: '/Dashboardmarketplace6.png', width: 1001, height: 2048 },
  { src: '/Dashboardmarketplace7.png', width: 1000, height: 2048 },
  { src: '/Dashboardmarketplace8.png', width: 1000, height: 2048 },
] as const;

/** Three web screens stacked diagonally left → right (same idea as client management). */
function MarketplaceWebTripleStack({ alt }: { alt: string }) {
  const layers = [
    {
      media: MARKETPLACE_WEB_TRIPLE[0],
      wrap: 'left-[3%] top-[12%] z-0 w-[45%] sm:w-[40%] -rotate-[6deg]',
      shadow: 'shadow-[0_16px_40px_-16px_rgba(15,23,42,0.28)]',
      delay: '0s',
    },
    {
      media: MARKETPLACE_WEB_TRIPLE[1],
      wrap: 'left-[28%] top-[16%] z-10 w-[46%] sm:w-[42%] rotate-[1deg]',
      shadow: 'shadow-[0_18px_44px_-14px_rgba(15,23,42,0.32)]',
      delay: '0.08s',
    },
    {
      media: MARKETPLACE_WEB_TRIPLE[2],
      wrap: 'right-[6%] bottom-[8%] z-20 w-[44%] sm:w-[40%] rotate-[5deg]',
      shadow: 'shadow-[0_22px_50px_-12px_rgba(10,97,215,0.36)]',
      delay: '0.16s',
    },
  ] as const;

  return (
    <div key="web" className="relative mx-auto h-full w-full max-w-4xl">
      {layers.map((layer, index) => (
        <div
          key={layer.media.src}
          className={`absolute animate-fade-in motion-reduce:animate-none ${layer.wrap}`}
          style={{ animationDuration: '0.5s', animationDelay: layer.delay, opacity: index === 0 ? 1 : 0 }}
        >
          <div
            className={`overflow-hidden rounded-xl border border-gray-200/90 bg-white p-1 ${layer.shadow}`}
          >
            <Image
              src={layer.media.src}
              alt={index === layers.length - 1 ? alt : ''}
              width={layer.media.width}
              height={layer.media.height}
              quality={90}
              className="block h-auto w-full rounded-lg"
              sizes="(min-width: 1024px) 480px, 55vw"
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function MarketplaceAppPhoneRow({ alt }: { alt: string }) {
  return (
    <div
      key="app"
      className="flex h-full w-full items-center justify-center gap-3 px-4 sm:gap-4 sm:px-8 animate-fade-in motion-reduce:animate-none"
      style={{ animationDuration: '0.45s' }}
    >
      {MARKETPLACE_APP_PHONES.map((phone, index) => (
        <div
          key={phone.src}
          className="w-[28%] max-w-[150px] overflow-hidden rounded-[1.1rem] border border-gray-200/90 bg-white shadow-[0_14px_36px_-16px_rgba(15,23,42,0.28)] sm:max-w-[170px] sm:rounded-[1.25rem]"
        >
          <Image
            src={phone.src}
            alt={index === 0 ? alt : ''}
            width={phone.width}
            height={phone.height}
            quality={90}
            className="block h-auto max-h-[280px] w-full object-contain object-top sm:max-h-[340px]"
            sizes="(min-width: 1024px) 170px, 28vw"
          />
        </div>
      ))}
    </div>
  );
}

function marketplaceShopHref(): string {
  if (process.env.NODE_ENV === 'development') return 'http://localhost:3002';
  return (process.env.NEXT_PUBLIC_MARKETPLACE_URL || 'https://shop.lakupak.com').replace(/\/$/, '');
}

function MarketplaceStorefrontSection() {
  const t = useTranslations('landing');
  const [active, setActive] = useState<MarketplaceStorefrontTab>('web');
  /** Fixed stage size so tab switches don’t jump the decorative background. */
  const marketplaceStageClass = 'h-[500px] sm:h-[600px]';

  return (
    <section id="marketplace-storefront" className="py-16 sm:py-20 bg-[#f7f9fc] border-t border-gray-200">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-10 max-w-3xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
            {t('marketplaceStorefront.title')}
          </h2>
          <p className="mt-3 text-base sm:text-lg text-gray-600 leading-relaxed">
            {t('marketplaceStorefront.subtitle')}
          </p>
          <a
            href={marketplaceShopHref()}
            className="mt-6 inline-flex bg-[#0a61d7] text-white px-7 py-3 rounded-xl text-sm font-semibold hover:bg-[#084ba6] transition-colors"
          >
            {t('marketplaceStorefront.cta')}
          </a>
        </Reveal>

        <Reveal>
          <FeatureMediaFrame
            className="mb-10"
            framed={false}
            minHeightClass={marketplaceStageClass}
            insetClass="p-2 sm:p-3"
          >
            {active === 'web' ? (
              <MarketplaceWebTripleStack alt={t('marketplaceStorefront.web.label')} />
            ) : (
              <MarketplaceAppPhoneRow alt={t('marketplaceStorefront.app.label')} />
            )}
          </FeatureMediaFrame>
        </Reveal>

        <Reveal>
          <div className="grid items-start gap-6 md:grid-cols-2 md:gap-8">
            {MARKETPLACE_STOREFRONT_TABS.map((tab) => {
              const isActive = active === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActive(tab)}
                  className={`group w-full appearance-none bg-transparent p-0 text-left border-x-0 border-b-0 border-t-2 pt-4 transition-colors ${
                    isActive
                      ? 'border-gray-900'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <h3
                    className={`text-base sm:text-lg font-bold leading-snug transition-colors ${
                      isActive ? 'text-gray-900' : 'text-gray-500'
                    }`}
                  >
                    {t(`marketplaceStorefront.${tab}.label`)}
                  </h3>
                  <p
                    className={`mt-2 text-sm leading-relaxed transition-colors ${
                      isActive ? 'text-gray-600' : 'text-gray-400'
                    }`}
                  >
                    {t(`marketplaceStorefront.${tab}.desc`)}
                  </p>
                </button>
              );
            })}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const DISTRIBUTOR_LOGOS = [
  { src: '/Distributor1.png', alt: 'CV Tiga Jaya', width: 601, height: 470 },
  { src: '/Distributor2.png', alt: 'Tanjung Pesona Jaya', width: 142, height: 107 },
  { src: '/Distributor3.png', alt: 'PT Indomarco Adi Prima', width: 708, height: 262 },
  { src: '/Distributor4.png', alt: 'Tigaraksa Satria', width: 590, height: 212 },
  { src: '/Distributor5.png', alt: 'Artaboga', width: 585, height: 406 },
  { src: '/Distributor6.png', alt: 'Borwita Citra Prima', width: 655, height: 201 },
  { src: '/Distributor7.png', alt: 'WSL', width: 195, height: 92 },
] as const;

function DistributorLogoMarquee() {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduceMotion(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const tracks = reduceMotion ? [DISTRIBUTOR_LOGOS] : [DISTRIBUTOR_LOGOS, DISTRIBUTOR_LOGOS];

  return (
    <div
      className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]"
    >
      <div className={reduceMotion ? 'flex flex-wrap items-center justify-center gap-x-14 gap-y-8 px-6' : 'flex w-max animate-scroll items-center'}>
        {tracks.map((track, trackIndex) => (
          <div
            key={trackIndex}
            className="flex shrink-0 items-center gap-14 pr-14"
            aria-hidden={trackIndex > 0 ? true : undefined}
          >
            {track.map((logo) => (
              <Image
                key={`${trackIndex}-${logo.src}`}
                src={logo.src}
                alt={trackIndex > 0 ? '' : logo.alt}
                width={logo.width}
                height={logo.height}
                className="h-16 w-auto object-contain sm:h-20"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LandingPage() {
  const router = useRouter();
  const t = useTranslations('landing');
  
  usePerformanceTracking();
  
  useEffect(() => {
    measurePerformance();
    const cleanup = trackScrollDepth();
    lazyLoadSection('features', () => undefined);
    lazyLoadSection('socialproof', () => undefined);
    return cleanup;
  }, []);
  
  const handleRegisterClick = () => {
    trackConversion('cta_click', 'register_button');
    router.push('/register');
  };

  // MVP pause: marketplace CTA
  // const handleLearnMoreClick = () => {
  //   trackConversion('cta_click', 'explore_marketplace_button');
  //   const marketplaceUrl = (
  //     process.env.NEXT_PUBLIC_MARKETPLACE_URL || 'https://lakupak-marketplace-web.onrender.com'
  //   ).replace(/\/$/, '');
  //   window.open(marketplaceUrl, '_blank', 'noopener,noreferrer');
  // };

  return (
    <ErrorBoundary>
      <div className="lakupak-marketing min-h-screen bg-white text-gray-900">
        <section
          id="home"
          className="lakupak-hero relative overflow-hidden pb-16 pt-24 sm:pt-28 sm:pb-20 bg-white"
        >
          <AuthDecorativeBackground variant="dotted" />

          <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 text-center">
            <HeroStagger delayMs={0}>
              <p className="mx-auto mb-5 inline-flex items-center rounded-full border border-[#c9dbf7] bg-white px-3.5 py-1 text-xs font-semibold text-[#0a61d7] sm:text-sm">
                {t('hero.badge')}
              </p>
            </HeroStagger>

            <HeroStagger delayMs={40}>
              <h1 className="text-4xl sm:text-5xl lg:text-[3.25rem] font-bold tracking-tight text-gray-900 leading-[1.12]">
                {t('hero.titleBefore')}
                <span className="block text-[#0a61d7]">{t('hero.titleAccent')}</span>
              </h1>
            </HeroStagger>

            <HeroStagger delayMs={160}>
              <p className="mx-auto mt-5 max-w-2xl text-base sm:text-lg text-gray-600 leading-relaxed">
                {t('hero.subtitle')}
              </p>
            </HeroStagger>

            <HeroStagger delayMs={280}>
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
                 <button
                  type="button"
                   onClick={handleRegisterClick}
                  className="w-full sm:w-auto bg-[#0a61d7] text-white px-7 py-3 rounded-xl text-sm font-semibold hover:bg-[#084ba6] transition-colors"
                  aria-label={t('hero.cta')}
                 >
                  {t('hero.cta')}
                 </button>
                 <button
                  type="button"
                  onClick={() => {
                    trackConversion('cta_click', 'contact_us');
                    window.location.href = 'mailto:yohanlakupakenterprise@gmail.com';
                  }}
                  className="w-full sm:w-auto border border-[#0a61d7] bg-white/90 text-[#0a61d7] px-7 py-3 rounded-xl text-sm font-semibold hover:bg-blue-50 transition-colors"
                  aria-label="Contact Us"
                 >
                  Contact Us
                 </button>
                 {/* MVP pause: marketplace CTA
                 <button 
                  type="button"
                   onClick={handleLearnMoreClick}
                  className="w-full sm:w-auto border border-gray-300 bg-white/80 text-gray-800 px-7 py-3 rounded-xl text-sm font-semibold hover:border-gray-400 hover:bg-white transition-colors"
                  aria-label={t('hero.learnmore')}
                 >
                  {t('hero.learnmore')}
                 </button>
                 */}
                 </div>
            </HeroStagger>
             </div>

          <HeroStagger delayMs={420} className="relative z-10 mx-auto mt-14 sm:mt-20 max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[1.35rem] border border-[#d9e4f3] bg-white p-1.5 sm:p-3 shadow-[0_30px_85px_-38px_rgba(10,97,215,0.4)]">
              <div className="flex items-center gap-2 border-b border-slate-100 px-3 pb-3 pt-1 sm:px-5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#0a61d7]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#b8d4f8]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#e2ebf8]" />
                <span className="ml-auto text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">Lakupak / Commerce workspace</span>
              </div>
              <Image src="/Dashboardhomeeng1.png" alt={t('hero.productPlaceholder')} width={1845} height={877} loading="eager" fetchPriority="high" quality={90} className="block h-auto w-full rounded-lg" sizes="(min-width: 1024px) 1152px, 100vw" />
            </div>
          </HeroStagger>
        </section>

        <section id="socialproof" className="overflow-hidden py-14 sm:py-16 border-t border-gray-100">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal>
              <p className="text-center text-sm font-medium text-gray-500 mb-8">{t('trust.title')}</p>
            </Reveal>
          </div>
          <DistributorLogoMarquee />
        </section>

        <SellingSection />

        <SupplyChainSection />

        {/* MVP pause: analytics feature section
        <SplitFeatureSection
          id="analytics"
          titleKey="features.analytics.title"
          subtitleKey="features.analytics.subtitle"
          placeholderKey="features.analytics.placeholder"
          mediaPosition="left"
          tone="muted"
          points={[
            {
              titleKey: 'features.analytics.financial.title',
              descKey: 'features.analytics.financial.desc',
              image: { src: '/Dashboardanalyticsfin.png', width: 952, height: 513 },
            },
            {
              titleKey: 'features.analytics.sales.title',
              descKey: 'features.analytics.sales.desc',
              image: { src: '/Dashboardanalyticscus.png', width: 887, height: 581 },
            },
            {
              titleKey: 'features.analytics.operational.title',
              descKey: 'features.analytics.operational.desc',
              image: { src: '/Dashboardanalyticsops.png', width: 835, height: 477 },
            },
          ]}
        />
        */}

        {/* Sales capabilities — compact, localized editorial mosaic. */}
        <section aria-labelledby="sales-mosaic-title" className="bg-white pt-14 pb-16 sm:pt-20 sm:pb-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mb-7 max-w-4xl">
              <div>
                <h2 id="sales-mosaic-title" className="text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">
                  {t('salesMosaic.title')}
                </h2>
              </div>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-gray-600">
                {t('salesMosaic.subtitle')}
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-3 md:auto-rows-min">
              {([
                { title: t('salesMosaic.cards.0.title'), description: t('salesMosaic.cards.0.description'), image: '/Dashboardsales13.png', area: 'md:row-span-2', theme: 'blue', icon: Target, heightClass: 'h-[350px] sm:h-[450px] md:h-[550px]' },
                { title: t('salesMosaic.cards.4.title'), description: t('salesMosaic.cards.4.description'), image: '/Dashboardsales14.png', area: 'md:col-span-2', theme: 'green', icon: ClipboardCheck, heightClass: 'h-[150px] sm:h-[180px] md:h-[188px]' },
                { title: t('salesMosaic.cards.2.title'), description: t('salesMosaic.cards.2.description'), image: '/Dashboardsales15.png', area: '', theme: 'orange', icon: Lightbulb, heightClass: 'h-[200px] sm:h-[240px] md:h-[260px]' },
                { title: t('salesMosaic.cards.3.title'), description: t('salesMosaic.cards.3.description'), image: '/Dashboardsales10.png', area: '', theme: 'blue', icon: BarChart3, heightClass: 'h-[200px] sm:h-[240px] md:h-[260px]' },
              ] as const).map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.title}
                    className={`group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-gray-200/80 ${
                      item.theme === 'blue'
                        ? 'bg-gradient-to-br from-[#F1F6FF] to-[#E3EEFF]'
                        : item.theme === 'green'
                          ? 'bg-gradient-to-br from-[#F1FAF0] to-[#E2F3E0]'
                          : 'bg-gradient-to-br from-[#FFF5EE] to-[#FFE7D7]'
                    } ${item.area}`}
                  >
                    <div className="px-4 pt-4 sm:px-5 sm:pt-5">
                      <div className="flex items-center gap-2.5">
                        <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          item.theme === 'blue'
                            ? 'bg-[#D8E8FF] text-[#0A61D7]'
                            : item.theme === 'green'
                              ? 'bg-[#D9F0D8] text-[#30812E]'
                              : 'bg-[#FFE0CC] text-[#CC4608]'
                        }`}>
                          <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                        </span>
                        <h3 className="text-lg font-bold tracking-tight text-gray-900">{item.title}</h3>
                      </div>
                      <p className="mt-2 max-w-lg text-sm leading-relaxed text-gray-600">{item.description}</p>
                    </div>
                    <div className="relative mt-2 flex min-h-0 items-center justify-center overflow-hidden px-2 pb-3">
                      <SalesMosaicImage src={item.image} alt={item.title} heightClass={item.heightClass} />
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="moat" className="py-16 sm:py-20 bg-[#f7f9fc] border-t border-gray-200">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal className="max-w-3xl mb-12">
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
                {t('features.moat.title')}
              </h2>
              <p className="mt-4 text-base sm:text-lg text-gray-600 leading-relaxed">
                {t('features.moat.subtitle')}
              </p>
            </Reveal>
            <div className="lakupak-moat-grid grid md:grid-cols-2 gap-5 md:gap-6">
              {([1, 2, 3, 4, 5, 6] as const).map((i) => (
                <Reveal key={i} delayMs={i * 40}>
                  <div className="border-t border-gray-200 pt-6">
                    <p className="text-xs font-semibold tracking-widest text-[#0a61d7] mb-3">
                      {String(i).padStart(2, '0')}
                    </p>
                    <h3 className="text-lg font-bold text-gray-900 mb-2">
                      {t(`features.moat.${i}.title`)}
                    </h3>
                    <p className="text-sm text-gray-600 leading-relaxed">{t(`features.moat.${i}.desc`)}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* MVP pause: <AutomationsSection /> */}

        <section id="how-it-works" className="py-16 sm:py-20 bg-white">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal className="mb-10 max-w-3xl">
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
                {t('howitworks.title')}
              </h2>
              <p className="mt-3 text-base sm:text-lg text-gray-600">
                {t('howitworks.subtitle')}
              </p>
            </Reveal>

            <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-14">
              <Reveal>
                <FeatureMediaFrame
                  framed={false}
                  minHeightClass="min-h-[280px] sm:min-h-[380px]"
                >
                  <HowItWorksOpportunityLapse alt={t('howitworks.2.title')} />
                </FeatureMediaFrame>
              </Reveal>

              <div className="space-y-6">
                {[1, 2, 3].map((i) => (
                  <Reveal key={i} delayMs={i * 80}>
                    <div className={i > 1 ? 'border-t border-gray-200 pt-5' : undefined}>
                      <p className="text-xs font-semibold tracking-widest text-[#0a61d7] mb-2">
                        {String(i).padStart(2, '0')}
                      </p>
                      <h3 className="text-lg font-bold text-gray-900 mb-1.5">
                        {t(`howitworks.${i}.title`)}
                      </h3>
                      <p className="text-sm text-gray-600 leading-relaxed">
                        {t(`howitworks.${i}.desc`)}
                      </p>
                    </div>
                  </Reveal>
                ))}
              </div>
            </div>
          </div>
        </section>

        <MarketplaceStorefrontSection />

        <section className="py-16 sm:py-20 bg-white">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal className="text-center mb-12">
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
                {t('testimonials.title')}
            </h2>
            </Reveal>
            <div className="grid md:grid-cols-2 gap-6">
              {[1, 2].map((i) => (
                <Reveal key={i} delayMs={i * 90}>
                  <blockquote className="rounded-2xl border border-gray-200 bg-white p-7 sm:p-8">
                    <p className="text-gray-700 leading-relaxed text-[15px]">“{t(`testimonials.${i}.text`)}”</p>
                    <footer className="mt-6">
                      <p className="text-sm font-semibold text-gray-900">{t(`testimonials.${i}.name`)}</p>
                      <p className="text-sm text-gray-500">{t(`testimonials.${i}.role`)}</p>
                    </footer>
                  </blockquote>
                </Reveal>
            ))}
          </div>
        </div>
      </section>

        <section className="py-16 sm:py-20 bg-gradient-to-b from-[#0a61d7] to-[#084ba6]">
          <Reveal className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 text-center">
            <h2 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
              {t('finalcta.title')}
          </h2>
            <p className="mt-4 text-base sm:text-lg text-blue-100 leading-relaxed">{t('finalcta.subtitle')}</p>
          <button
              type="button"
            onClick={handleRegisterClick}
              className="mt-8 bg-white text-[#0a61d7] px-8 py-3.5 rounded-xl text-sm font-semibold hover:bg-blue-50 transition-colors"
              aria-label={t('finalcta.cta')}
          >
              {t('finalcta.cta')}
          </button>
          </Reveal>
      </section>
    </div>
    </ErrorBoundary>
  );
}
