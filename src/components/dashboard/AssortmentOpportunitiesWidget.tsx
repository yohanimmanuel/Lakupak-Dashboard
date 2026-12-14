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

  return (
    <p className="text-sm leading-6 text-gray-700">
      {metrics.length > 0 ? (
        <>
          <span className="text-xl font-semibold text-[#0a61d7]">{metrics[0].value}</span>{' '}
          {metrics[0].label.toLowerCase()}
          {metrics[1] ? (
            <>
              {' · '}
              <span className="text-lg font-semibold text-[#0a61d7]">{metrics[1].value}</span>{' '}
              {metrics[1].label.toLowerCase()}
            </>
          ) : null}
        </>
      ) : <span className="text-gray-500">{t('emptyHint')}</span>}
    </p>
  );
}
