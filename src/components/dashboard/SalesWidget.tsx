'use client';

import { useTranslations } from 'next-intl';

export type SalesTeamSummary = {
  id: string;
  name: string;
  memberCount: number;
};

export type SalesSummary = {
  teams: SalesTeamSummary[];
  totalAgents: number;
  activeAgents: number;
};

type SalesWidgetProps = {
  salesSummary: SalesSummary | null;
};

export default function SalesWidget({ salesSummary }: SalesWidgetProps) {
  const t = useTranslations('dashboard.home.widgets.sales');

  const summary = salesSummary ?? { teams: [], totalAgents: 0, activeAgents: 0 };
  const hasTeams = summary.teams.length > 0 || summary.totalAgents > 0;

  return (
    <div className="min-w-0 space-y-3">
      <section className="border-b border-[#e6e6e6] pb-3">
        <p className="text-xs text-gray-500">{t('agents')}</p>
        <div className="mt-1 flex items-baseline gap-2">
          <p className="text-2xl font-semibold text-black">{summary.activeAgents.toLocaleString()}</p>
          <p className="text-xs text-gray-500">/ {summary.totalAgents.toLocaleString()}</p>
        </div>
      </section>
      <section>
        <p className="text-xs text-gray-500">{t('teams')}</p>
        <p className="mt-1 text-2xl font-semibold text-black">{summary.teams.length.toLocaleString()}</p>
        {summary.teams[0] && (
          <p className="mt-1 truncate text-xs text-gray-500">
            {summary.teams[0].name} · {summary.teams[0].memberCount.toLocaleString()} {t('members')}
          </p>
        )}
        {!hasTeams && <p className="mt-1 text-xs text-gray-500">{t('noTeamsHint')}</p>}
      </section>
    </div>
  );
}
