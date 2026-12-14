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
    <div className="min-w-0 space-y-2">
      {hasTeams ? (
        <>
          <p className="text-2xl font-semibold text-black">{summary.activeAgents.toLocaleString()} <span className="text-sm font-normal text-gray-500">/ {summary.totalAgents.toLocaleString()} {t('agents')}</span></p>
          <p className="text-xs text-gray-500">{t('teamsAndPeople')} · {summary.teams.length.toLocaleString()} {t('teams')}</p>
          {summary.teams[0] && (
            <p className="truncate border-t border-[#e6e6e6] pt-2 text-xs text-gray-600">{summary.teams[0].name} · {summary.teams[0].memberCount.toLocaleString()} {t('members')}</p>
          )}
        </>
      ) : (
        <p className="text-xs text-gray-500">{t('noTeamsHint')}</p>
      )}
    </div>
  );
}
