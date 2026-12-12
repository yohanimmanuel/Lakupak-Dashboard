'use client';

import Image from 'next/image';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Reveal } from '../Reveal';
import { AuthDecorativeBackground } from '@/components/auth/AuthDecorativeBackground';
import { FEATURE_MENU_GROUPS, FEATURE_MODULES, featurePath } from './modules';


const FEATURE_PREVIEW_IMAGES: Record<string, string> = {
  products: '/Dashboardproducts2.png',
  suppliers: '/Dashboardclientsupplier.png',
  buyers: '/Dashboardclientbuyer1.png',
  orders: '/Dashboardorders1.png',
  offers: '/Dashboardoffers.png',
  sales: '/Dashboardsales7.png',
  automations: '/Dashboardautomations.png',
  analytics: '/Dashboardanalyticseng.png',
  marketplace: '/Dashboardmarketplace5.png',
  'laku-ai': '/DashboardAI.png',
};

function previewFor(slug: string): string {
  const key = Object.keys(FEATURE_PREVIEW_IMAGES).find((part) => slug.toLowerCase().includes(part));
  return key ? FEATURE_PREVIEW_IMAGES[key] : '/Dashboardhomeeng1.png';
}

export default function FeaturesHubPage() {
  const t = useTranslations('featureModules');
  const locale = useLocale();
  const router = useRouter();

  return (
    <div className="lakupak-marketing min-h-screen bg-white text-gray-900">
      <section className="relative overflow-hidden pt-24 sm:pt-28 pb-14 sm:pb-16 bg-gradient-to-b from-white via-[#f8fbff] to-white">
        <AuthDecorativeBackground variant="dotted" />
        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal className="max-w-3xl">
            <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-gray-900 leading-tight">
              {t('hub.title')}
            </h1>
            <p className="mt-4 text-base sm:text-lg text-gray-600 leading-relaxed max-w-2xl">
              {t('hub.subtitle')}
            </p>
            <button
              type="button"
              onClick={() => router.push('/register')}
              className="mt-8 bg-[#0a61d7] text-white px-7 py-3 rounded-xl text-sm font-semibold hover:bg-[#084ba6] transition-colors"
            >
              {t('cta')}
            </button>
          </Reveal>
        </div>
        <div className="relative z-10 mx-auto mt-10 max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white p-2 shadow-[0_28px_70px_-40px_rgba(15,23,42,0.35)] sm:p-3">
              <Image
                src="/Dashboardhomeeng1.png"
                alt="Lakupak commerce dashboard"
                width={1845}
                height={877}
                quality={90}
                className="h-auto w-full rounded-xl"
                sizes="(min-width: 1024px) 1200px, 94vw"
              />
            </div>
          </Reveal>
        </div>
      </section>

      <section className="pb-20 pt-12 sm:pt-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-14">
          {FEATURE_MENU_GROUPS.map((group) => {
            const items = FEATURE_MODULES.filter((m) => m.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <Reveal>
                  <p className="text-xs font-semibold tracking-widest uppercase text-[#0a61d7] mb-5">
                    {t(`menu.groups.${group}`)}
                  </p>
                </Reveal>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {items.map((m, i) => {
                    const Icon = m.icon;
                    return (
                      <Reveal key={m.slug} delayMs={i * 60}>
                        <button
                          type="button"
                          onClick={() => router.push(featurePath(locale, m.slug))}
                          className="group flex w-full h-full flex-col overflow-hidden text-left rounded-2xl border border-gray-200 bg-white hover:border-[#0a61d7]/40 hover:shadow-[0_18px_45px_-30px_rgba(10,97,215,0.3)] transition-[border-color,box-shadow] duration-200"
                        >
                          <div className="relative overflow-hidden border-b border-slate-100 bg-[#f1f6ff]">
                            <Image src={previewFor(m.slug)} alt="" width={920} height={540} className="block h-44 w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.025] sm:h-48" sizes="(min-width: 1024px) 360px, 90vw" />
                          </div>
                          <div className="flex flex-1 flex-col p-5 sm:p-6">
                            <Icon className="mb-3 h-5 w-5 text-[#0a61d7]" strokeWidth={1.75} />
                            <h2 className="text-lg font-bold tracking-tight text-gray-900">{t(`${m.slug}.menuLabel`)}</h2>
                            <p className="mt-2 text-sm text-gray-600 leading-relaxed line-clamp-3">{t(`${m.slug}.subtitle`)}</p>
                            <span className="mt-auto pt-5 text-xs font-semibold text-[#0a61d7]">Explore feature →</span>
                          </div>
                        </button>
                      </Reveal>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
