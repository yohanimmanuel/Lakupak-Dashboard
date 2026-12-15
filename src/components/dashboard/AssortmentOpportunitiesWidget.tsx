'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';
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
  const [topMatches, setTopMatches] = useState<Array<{ productName: string; priorityScore: number }>>([]);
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
        const matches = await fetch('/api/products/opportunities?page=1&limit=20&group=family', { credentials: 'include' });
        if (cancelled) return;
        if (matches.ok) {
          const listing = (await matches.json()) as { rows?: Array<{ productName: string; priorityScore: number }> };
          if (cancelled) return;
          const ranked = [...(listing.rows ?? [])].sort((a, b) => b.priorityScore - a.priorityScore);
          setTopMatches(ranked.slice(0, 5));
        } else setTopMatches([]);
      } catch {
        if (cancelled) return;
        setMetrics([]);
        setTopMatches(null);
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
  const leads = id
    ? ['Ada ', 'Analisis kecocokan menemukan ', 'Saat ini terdapat ']
    : ['There are ', 'Product matching identified ', 'Currently, '];
  const endings = id
    ? [' kecocokan produk-retailer terbuka', ' kecocokan untuk ditinjau', ' peluang kecocokan tersedia']
    : [' open product-retailer matches', ' matches to review', ' available product-retailer matches'];
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-[#0a61d7] p-3 text-white">
        <p className="mb-2 flex items-center gap-2 text-xs font-semibold">
          <Sparkles className="h-3.5 w-3.5" />{t('aiAnalysis')}
        </p>
        <p className="text-xs leading-5">
          {leads[phraseVariant]}<strong className="text-base">{count}</strong>{endings[phraseVariant]}
          {secondary !== undefined && <>{id ? ', dengan rata-rata skor ' : ', with an average match score of '}<strong className="text-base">{secondary}</strong></>}.
        </p>
      </div>
      {topMatches.length > 0 && Number(count) > 0 && (
        <div className="flex flex-wrap gap-2">
          {topMatches.map((match, index) => (
            <Link
              key={`${match.productName}-${index}`}
              href="/products/opportunities"
              title={id ? `Tinjau peluang: ${match.productName}` : `Review opportunity: ${match.productName}`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#e6e6e6] bg-white px-3 py-1.5 text-xs font-medium text-[#0a61d7] hover:border-[#0a61d7]"
            >
              <span className="truncate">{id ? 'Tinjau' : 'Review'} {match.productName}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          ))}
        </div>
      )}
      <p className="text-[11px] leading-4 text-gray-500">
        {id ? 'Analisis AI dapat keliru; periksa kecocokan sebelum mengambil keputusan.' : 'AI analysis can be inaccurate; verify matches before taking action.'}
      </p>
    </div>
  );
}
