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
  const [phraseVariant, setPhraseVariant] = useState(0);
  useEffect(() => { setPhraseVariant(Math.floor(Math.random() * 3)); }, []);
  const [metrics, setMetrics] = useState<AnalysisMetric[]>([]);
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
      } catch {
        if (cancelled) return;
        setMetrics([]);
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

  const count = metrics[0]?.value ?? '0';
  const secondary = metrics[1]?.value;
  const id = locale === 'id';
  const openings = id
    ? ['Saat ini ada ', 'Analisis kecocokan menemukan ', 'Peluang produk-retailer: ']
    : ['There are currently ', 'Product matching identified ', 'Retailer matching indicates '];
  const endings = id
    ? [' kecocokan terbuka', ' kecocokan produk dan retailer', ' peluang kecocokan yang tersedia']
    : [' open product-retailer matches', ' product-retailer matches', ' available product-retailer matches'];
  return (
    <p className="text-xs leading-5 text-white">
      {openings[phraseVariant]}
      <span className="text-base font-semibold text-white">{count}</span>
      {endings[phraseVariant]}
      {secondary !== undefined ? (
        <>
          {id ? ', dengan rata-rata skor ' : ', with an average match score of '}
          <span className="text-base font-semibold text-white">{secondary}</span>
        </>
      ) : null}
      .{' '}{id ? 'Gunakan hasil kecocokan ini untuk meninjau produk yang relevan bagi retailer dan menentukan peluang penawaran berikutnya.' : 'Use these matching signals to review relevant products for retailers and identify the next potential sales introduction.'}
    </p>
  );
}
