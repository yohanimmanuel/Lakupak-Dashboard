'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

type AnalysisMetric = { label: string; value: string; hint: string };
type AnalysisCard = {
  title: string;
  body: string;
  points?: string[];
  kind: string;
  metricValue: string;
  metricLabel: string;
};

function analysisKindClass(kind: string): string {
  if (kind === 'coPurchase') return 'bg-violet-100 text-violet-700';
  if (kind === 'segmentFit') return 'bg-emerald-100 text-emerald-700';
  if (kind === 'purchasingActivity') return 'bg-amber-100 text-amber-700';
  if (kind === 'priceSuitability') return 'bg-sky-100 text-sky-700';
  return 'bg-blue-100 text-blue-700';
}

export default function AssortmentOpportunitiesWidget() {
  const t = useTranslations('dashboard.home.widgets.opportunities');
  const locale = useLocale();
  const [metrics, setMetrics] = useState<AnalysisMetric[]>([]);
  const [cards, setCards] = useState<AnalysisCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const response = await fetch(
          `/api/products/opportunities/analysis?locale=${encodeURIComponent(locale)}`,
          { credentials: 'include' },
        );
        if (!response.ok) throw new Error('analysis failed');
        const payload = (await response.json()) as {
          cards?: AnalysisCard[];
          metrics?: AnalysisMetric[];
        };
        if (cancelled) return;
        // Keep only the opportunity-focused stats for the compact home widget.
        setMetrics((payload.metrics ?? []).slice(2, 4));
        setCards(payload.cards ?? []);
      } catch {
        if (cancelled) return;
        setMetrics([]);
        setCards([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [locale]);

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-6">
        <div className="h-6 w-6 animate-spin rounded-full border-4 border-[#0a61d7] border-t-transparent" />
        <p className="text-sm text-gray-600">{t('loading')}</p>
      </div>
    );
  }

  // The full opportunities page owns the detailed matching analysis.
  // Home surfaces only the top signal and the existing API's summary metrics.
  const top = cards[0];
  const points = top
    ? (top.points?.length ? top.points : (top.body ?? '').split(/(?<=\\.)\\s+/)).filter(Boolean)
    : [];
  return (
    <div className="min-w-0 space-y-3">
      <p className="text-xs leading-5 text-gray-500">{t('summary')}</p>
      {metrics.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {metrics.map((metric) => (
            <div key={metric.label} className="min-w-0">
              <p className="text-2xl font-bold leading-none text-black">{metric.value}</p>
              <p className="mt-1 text-xs text-gray-500">{metric.label}</p>
            </div>
          ))}
        </div>
      )}
      {top ? (
        <div className="min-w-0 rounded-lg border border-[#e6e6e6] bg-white p-3">
          <p className="text-[11px] font-semibold text-gray-500">{t('signalTitle')}</p>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0 truncate text-sm font-semibold text-black">{top.title}</p>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${analysisKindClass(top.kind)}`}>
              {t.has(`kinds.${top.kind}` as 'kinds.categoryAffinity')
                ? t(`kinds.${top.kind}` as 'kinds.categoryAffinity')
                : top.kind}
            </span>
          </div>
          <p className="mt-1 text-xs text-gray-600 line-clamp-2">{points[0] || top.body}</p>
          <p className="mt-1 text-xs font-semibold text-[#0a61d7]">{top.metricValue} {top.metricLabel}</p>
        </div>
      ) : (
        <p className="text-xs text-gray-500">{t('emptyHint')}</p>
      )}
    </div>
  );
}
