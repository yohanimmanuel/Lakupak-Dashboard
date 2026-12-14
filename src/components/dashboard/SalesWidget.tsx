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
    <p className="text-xs leading-5 text-white">
      {hasTeams ? (
        <>
          <span className="text-base font-semibold">{summary.activeAgents.toLocaleString()}</span> / {summary.totalAgents.toLocaleString()} {t('agents').toLowerCase()} · {summary.teams.length.toLocaleString()} {t('teams').toLowerCase()}.
          {' '}{summary.teams[0] ? `${summary.teams[0].name} has ${summary.teams[0].memberCount.toLocaleString()} ${t('members').toLowerCase()} in the current sales team overview.` : t('teamsAndPeople')}
        </>
      ) : t('noTeamsHint')}
    </p>
  );
}
