'use client';

import type { ComponentProps } from 'react';
import { AnalyticsRevenueTrendChart } from '@/components/analyticsperformance/FinancialAnalytics';

type AnalyticsWidgetProps = {
  revenueData: ComponentProps<typeof AnalyticsRevenueTrendChart>['revenueData'];
  totalRevenue: number;
  userCurrency: string;
  hasData: boolean;
};

export default function AnalyticsWidget({
  revenueData,
  userCurrency,
  hasData,
}: AnalyticsWidgetProps) {
  return (
    <div className="min-w-0">
      <AnalyticsRevenueTrendChart
        revenueData={revenueData}
        userCurrency={userCurrency}
        hasData={hasData}
        compact
      />
    </div>
  );
}
