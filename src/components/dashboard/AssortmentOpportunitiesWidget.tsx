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

  const top = cards[0];
  return (
    <div className="min-w-0 space-y-2">
      {metrics.length > 0 ? (
        <p className="text-sm leading-5 text-gray-700">
          <strong className="text-xl text-black">{metrics[0].value}</strong>{' '}
          {metrics[0].label.toLowerCase()}
          {metrics[1] && <span className="text-gray-500"> · {metrics[1].value} {metrics[1].label.toLowerCase()}</span>}
        </p>
      ) : <p className="text-xs text-gray-500">{t('emptyHint')}</p>}
      {top && (
        <div className="border-t border-[#e6e6e6] pt-2">
          <p className="text-xs text-gray-500">{t('signalTitle')}</p>
          <p className="mt-1 text-sm font-semibold text-black">{top.title}</p>
          <p className="mt-1 line-clamp-2 text-xs text-gray-600">{top.points?.[0] || top.body}</p>
        </div>
      )}
    </div>
  );
}
