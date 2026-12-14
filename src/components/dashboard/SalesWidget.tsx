'use client';

import { useLocale, useTranslations } from 'next-intl';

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
  const locale = useLocale();

  const summary = salesSummary ?? { teams: [], totalAgents: 0, activeAgents: 0 };
  const hasTeams = summary.teams.length > 0 || summary.totalAgents > 0;

  return (
    <p className="text-xs leading-5 text-gray-600">
      {hasTeams ? (
        <>
          <span className="text-base font-semibold text-black">{summary.activeAgents.toLocaleString()}</span> / {summary.totalAgents.toLocaleString()} {t('agents').toLowerCase()} · {summary.teams.length.toLocaleString()} {t('teams').toLowerCase()}.
          {' '}{summary.teams[0] ? (locale === 'id' ? `Tim ${summary.teams[0].name} memiliki ${summary.teams[0].memberCount.toLocaleString()} anggota dalam ringkasan penjualan saat ini.` : `${summary.teams[0].name} has ${summary.teams[0].memberCount.toLocaleString()} members in the current sales team overview.`) : t('teamsAndPeople')}
        </>
      ) : t('noTeamsHint')}
    </p>
  );
}
