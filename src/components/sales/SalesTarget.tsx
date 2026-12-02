'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { SalesAgent } from './TeamList';
import { useUserStore } from '@/store/userStore';
import { formatCurrency, getDefaultCurrency } from '@/utils/currencyUtils';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import { loadAgentOrders, parsePeriod, totalsForPeriod, type OrderStat } from '@/lib/sales/targetProgress';

interface SalesTargetRow {
  id: string;
  period: string;
  goal: number;
  achieved: number;
  unitsSold: number;
}

const MONTH_KEYS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
] as const;

function canonicalPeriodValue(period: string): string {
  const parsed = parsePeriod(period);
  if (!parsed) return '';
  const key = MONTH_KEYS[parsed.month];
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function PeriodSelect({
  value,
  placeholder,
  options,
  onChange,
}: {
  value: string;
  placeholder: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = options.find((option) => option.value === value)?.label ?? placeholder;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div ref={rootRef} className={`relative w-full ${open ? 'z-30' : ''}`}>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100"
        onClick={() => setOpen((next) => !next)}
      >
        <span className={`min-w-0 flex-1 truncate text-left ${value ? 'text-gray-700' : 'text-gray-400'}`}>
          {current}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0" />
      </button>
      {open ? (
        <div className="absolute left-0 z-30 mt-2 max-h-56 w-full min-w-52 overflow-y-auto rounded-lg border border-[#e6e6e6] bg-white shadow">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`block w-full px-4 py-2 text-left text-sm hover:bg-gray-100 ${
                option.value === value ? 'font-semibold text-[#0a61d7]' : 'text-gray-700'
              }`}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface SalesTargetProps {
  formData: Partial<SalesAgent>;
  onFormChange: (updates: Partial<SalesAgent>) => void;
  onTabCompletion: (tabId: 'target' | 'clients' | 'report', isComplete: boolean) => void;
  mode: 'create' | 'edit';
}

export default function SalesTarget({
  formData,
  onFormChange,
  onTabCompletion,
  mode,
}: SalesTargetProps) {
  const { tSalesTarget } = useSalesTranslations();
  const user = useUserStore(state => state.user);
  const [targetRows, setTargetRows] = useState<SalesTargetRow[]>(() => {
    // Use existing targets from formData if available (both create and edit mode)
    if (formData.salesTargets && formData.salesTargets.length > 0) {
      return formData.salesTargets.map(t => ({
        id: t.id || `target-${Date.now()}-${Math.random()}`,
        period: t.period,
        goal: t.goal,
        achieved: t.achieved || 0,
        unitsSold: t.unitsSold || 0,
      }));
    }
    // For create mode or when no targets exist, show 1 placeholder
    return [
      {
        id: 'target-placeholder-1',
        period: '',
        goal: 0,
        achieved: 0,
        unitsSold: 0,
      },
    ];
  });

  const userCurrency = user?.currency || getDefaultCurrency();
  const [orderStats, setOrderStats] = useState<OrderStat[]>([]);
  const orderStatsRef = useRef(orderStats);
  orderStatsRef.current = orderStats;

  // Use ref to track previous formData.salesTargets to avoid unnecessary updates
  const prevFormDataTargetsRef = useRef<typeof formData.salesTargets | undefined>(undefined);
  const targetRowsRef = useRef(targetRows);
  targetRowsRef.current = targetRows; // Keep ref in sync

  // Sync targets with formData when it changes (both create and edit mode)
  useEffect(() => {
    // Only update if formData.salesTargets actually changed
    if (formData.salesTargets !== prevFormDataTargetsRef.current) {
      prevFormDataTargetsRef.current = formData.salesTargets;
      
      if (formData.salesTargets && formData.salesTargets.length > 0) {
        const formTargets = formData.salesTargets.map(t => ({
          id: t.id || `target-${Date.now()}-${Math.random()}`,
          period: t.period,
          goal: t.goal,
          achieved: t.achieved || 0,
          unitsSold: t.unitsSold || 0,
        }));
        // Use shallow comparison for length and key fields to avoid JSON.stringify
        const currentTargets = targetRowsRef.current;
        const hasChanged = currentTargets.length !== formTargets.length ||
          currentTargets.some((t, idx) => 
            t.id !== formTargets[idx]?.id || 
            t.period !== formTargets[idx]?.period || 
            t.goal !== formTargets[idx]?.goal
          );
        if (hasChanged) {
          setTargetRows(formTargets);
        }
      }
      // If formData was cleared, keep local state (user might be editing)
      // Don't reset to placeholder if user has entered data
    }
  }, [formData.salesTargets]); // Only depend on formData.salesTargets

  // Calculate tab completion during render (not in useEffect)
  const hasValidTargets = useMemo(() => {
    return targetRows.some(row => 
      row.period.trim() && row.goal > 0
    );
  }, [targetRows]);

  // Only call onTabCompletion when completion status actually changes
  // onTabCompletion is wrapped in useCallback in parent, so it's stable
  useEffect(() => {
    onTabCompletion('target', hasValidTargets);
  }, [hasValidTargets, onTabCompletion]);

  const publishRows = (rows: SalesTargetRow[]) => {
    const next = rows.map((row) => {
      const totals = totalsForPeriod(row.period, orderStatsRef.current);
      return { ...row, achieved: totals.achieved, unitsSold: totals.unitsSold };
    });
    setTargetRows(next);
    onFormChange({
      salesTargets: next.map((row) => ({
        id: row.id,
        period: row.period,
        goal: row.goal,
        achieved: row.achieved,
        unitsSold: row.unitsSold,
      })),
    });
  };

  useEffect(() => {
    if (mode !== 'edit' || !formData.id || !user?.id) {
      setOrderStats([]);
      return;
    }

    let cancelled = false;
    const userId = user.id;
    const agentId = formData.id;
    const loadOrders = async () => {
      if (userId == null) return;
      try {
        const collected = await loadAgentOrders(userId, agentId);
        if (!cancelled) setOrderStats(collected);
      } catch (error) {
        console.error('Failed to calculate sales target progress', error);
        if (!cancelled) setOrderStats([]);
      }
    };

    void loadOrders();
    return () => {
      cancelled = true;
    };
  }, [mode, formData.id, user?.id]);

  useEffect(() => {
    const current = targetRowsRef.current;
    const next = current.map((row) => {
      const totals = totalsForPeriod(row.period, orderStats);
      return { ...row, achieved: totals.achieved, unitsSold: totals.unitsSold };
    });
    const changed = next.some(
      (row, index) =>
        row.achieved !== current[index]?.achieved ||
        row.unitsSold !== current[index]?.unitsSold,
    );
    if (!changed) return;
    setTargetRows(next);
    onFormChange({
      salesTargets: next.map((row) => ({
        id: row.id,
        period: row.period,
        goal: row.goal,
        achieved: row.achieved,
        unitsSold: row.unitsSold,
      })),
    });
  }, [orderStats, onFormChange]);

  const handleAddRow = () => {
    publishRows([
      ...targetRows,
      {
        id: `target-${Date.now()}`,
        period: '',
        goal: 0,
        achieved: 0,
        unitsSold: 0,
      },
    ]);
  };

  const handleDeleteRow = (rowId: string) => {
    if (targetRows.length > 1) {
      publishRows(targetRows.filter((row) => row.id !== rowId));
    }
  };

  const handleUpdateRow = (rowId: string, field: 'period' | 'goal', value: string | number) => {
    publishRows(
      targetRows.map((row) => (row.id === rowId ? { ...row, [field]: value } : row)),
    );
  };

  const formatCurrencyAmount = (amount: number) => {
    if (!amount) return '';
    return formatCurrency(amount, userCurrency);
  };

  const monthChoices = MONTH_KEYS.map((key) => ({
    value: key.charAt(0).toUpperCase() + key.slice(1),
    label: tSalesTarget.has(`months.${key}`) ? tSalesTarget(`months.${key}`) : key,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 mb-1">{tSalesTarget('title')}</h3>
        <p className="text-sm text-gray-500">{tSalesTarget('optionalNote')}</p>
      </div>

      {/* Sales Target Table */}
      <div className="border border-[#e6e6e6] rounded-lg">
        <div>
          <table className="w-full">
            <thead>
              <tr className="bg-gray-100 border-b border-[#e6e6e6]">
                <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {tSalesTarget('period')}
                </th>
                <th className="text-right py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {tSalesTarget('goal', { currency: userCurrency })}
                </th>
                <th className="text-right py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {tSalesTarget('achieved', { currency: userCurrency })}
                </th>
                <th className="text-right py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {tSalesTarget('unitsSold')}
                </th>
                <th className="text-center py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider w-28">
                  {tSalesTarget('actions')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {targetRows.map((row) => (
                <tr key={row.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                  <td className="py-3 px-4">
                    <PeriodSelect
                      value={canonicalPeriodValue(row.period)}
                      placeholder={tSalesTarget('periodPlaceholder')}
                      options={monthChoices}
                      onChange={(period) => handleUpdateRow(row.id, 'period', period)}
                    />
                  </td>
                  <td className="py-3 px-4">
                    <input
                      type="number"
                      value={row.goal || ''}
                      onChange={(e) => handleUpdateRow(row.id, 'goal', parseFloat(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full text-xs text-black text-right border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent"
                      min="0"
                    />
                  </td>
                  <td className="py-3 px-4">
                    <input
                      type="text"
                      value={formatCurrency(row.achieved || 0, userCurrency)}
                      readOnly
                      disabled
                      aria-label={tSalesTarget('achieved', { currency: userCurrency })}
                      className="w-full cursor-not-allowed text-xs text-right text-gray-500 border border-gray-200 rounded-lg px-3 py-2 bg-gray-50"
                    />
                  </td>
                  <td className="py-3 px-4">
                    <input
                      type="text"
                      value={String(totalsForPeriod(row.period, orderStats).unitsSold)}
                      readOnly
                      disabled
                      aria-label={tSalesTarget('unitsSold')}
                      className="w-full cursor-not-allowed text-xs text-right text-gray-500 border border-gray-200 rounded-lg px-3 py-2 bg-gray-50"
                    />
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={handleAddRow}
                        className="p-2 text-[#0a61d7] hover:bg-blue-50 rounded-lg transition-colors"
                        aria-label={tSalesTarget('addRow')}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRow(row.id)}
                        disabled={targetRows.length <= 1}
                        className="p-2 text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent"
                        aria-label={tSalesTarget('deleteRow')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Summary (if there are targets) */}
      {targetRows.length > 0 && targetRows.some(r => r.goal > 0) && (
        <div className="bg-gray-50 border border-[#e6e6e6] rounded-lg p-3">
          <h4 className="text-sm font-semibold text-gray-900 mb-3">{tSalesTarget('summary')}</h4>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <p className="text-xs text-gray-500 mb-1">{tSalesTarget('totalGoal')}</p>
              <p className="text-sm font-semibold text-gray-900">
                {formatCurrencyAmount(targetRows.reduce((sum, r) => sum + (r.goal || 0), 0))}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-1">{tSalesTarget('totalAchieved')}</p>
              <p className="text-sm font-semibold text-gray-900">
                {formatCurrencyAmount(targetRows.reduce((sum, r) => sum + (r.achieved || 0), 0))}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-1">{tSalesTarget('totalUnitsSold')}</p>
              <p className="text-sm font-semibold text-gray-900">
                {targetRows.reduce((sum, row) => sum + totalsForPeriod(row.period, orderStats).unitsSold, 0)}{' '}
                {tSalesTarget('units')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Info Note */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
        <p className="text-sm text-blue-800">{tSalesTarget('note')}</p>
      </div>
    </div>
  );
}

