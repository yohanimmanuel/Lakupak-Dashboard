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
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-2xl font-semibold text-black">{summary.activeAgents.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{t('agents')}</p>
        </div>
        <div>
          <p className="text-2xl font-semibold text-black">{summary.teams.length.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{t('teams')}</p>
        </div>
      </div>
      <div className="border-t border-[#e6e6e6] pt-2">
        <p className="text-xs text-gray-500">{t('agents')}: <span className="font-semibold text-black">{summary.activeAgents.toLocaleString()} / {summary.totalAgents.toLocaleString()}</span></p>
        {summary.teams[0] && <p className="mt-1 truncate text-xs text-gray-600">{summary.teams[0].name} · {summary.teams[0].memberCount.toLocaleString()} {t('members')}</p>}
        {!hasTeams && <p className="mt-1 text-xs text-gray-500">{t('noTeamsHint')}</p>}
      </div>
    </div>
  );
}
