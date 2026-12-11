'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { StockLevel } from '@/types/product';

type PricingAnchorConfigurationProps = {
  stockLevels: StockLevel[];
  sellingPriceUnit: string;
  purchasePriceUnit: string;
  title: string;
  description: string;
  sellingLabel: string;
  purchaseLabel: string;
  marketplaceLabel: string;
  marketplaceHint: string;
  disabled?: boolean;
  stockLevelPricingControl?: ReactNode;
  onChange(kind: 'selling' | 'purchase', unitName: string): void;
  onMarketplaceVisibilityChange(levelName: string, visible: boolean): void;
};

type PricingUnitKind = 'selling' | 'purchase';

/** Shared product-level pricing anchor controls used by the catalog and import setup. */
export default function PricingAnchorConfiguration({
  stockLevels,
  sellingPriceUnit,
  purchasePriceUnit,
  title,
  description,
  sellingLabel,
  purchaseLabel,
  marketplaceLabel,
  marketplaceHint,
  disabled = false,
  stockLevelPricingControl,
  onChange,
  onMarketplaceVisibilityChange,
}: PricingAnchorConfigurationProps) {
  const [openDropdown, setOpenDropdown] = useState<PricingUnitKind | null>(null);
  const options = stockLevels.filter(
    (level) => level.name.trim().length > 0 && Number.isSafeInteger(level.piecesPerUnit) && level.piecesPerUnit > 0,
  );

  const renderDropdown = (
    kind: PricingUnitKind,
    label: string,
    selectedUnit: string,
  ) => {
    const isOpen = openDropdown === kind;
    const selectedLabel = options.find((level) => level.name === selectedUnit)?.name ?? selectedUnit ?? 'Pieces';

    return (
      <div className="block min-w-0 text-xs font-medium text-gray-700">
        <span className="mb-2 block">{label}</span>
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenDropdown((current) => (current === kind ? null : kind))}
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-left text-black flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-[#0a61d7] focus:border-transparent disabled:bg-gray-50 disabled:cursor-not-allowed"
          >
            <span className="truncate">{selectedLabel}</span>
            <ChevronDown className={`ml-2 h-4 w-4 shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>

          {isOpen && !disabled && (
            <div
              role="listbox"
              aria-label={label}
              className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-[#e6e6e6] bg-white shadow-lg"
            >
              {options.map((level) => {
                const selected = level.name === selectedUnit;
                return (
                  <button
                    key={`${kind}-${level.name}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(kind, level.name);
                      setOpenDropdown(null);
                    }}
                    className={`block w-full px-3 py-2 text-left text-xs hover:bg-gray-100 ${
                      selected ? 'font-semibold text-[#0a61d7]' : 'text-gray-700'
                    }`}
                  >
                    {level.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className="mb-4 rounded-lg border border-[#e6e6e6] bg-white p-4">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        <p className="mt-1 text-xs text-gray-500">{description}</p>
      </div>
      <div className="mb-4">
        <p className="text-xs font-medium text-gray-700">{marketplaceLabel}</p>
        <p className="mt-1 text-xs text-gray-500">{marketplaceHint}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {options.map((level) => {
            const checked = level.sellOnMarketplace !== false;
            const lastChecked = checked && options.filter((item) => item.sellOnMarketplace !== false).length <= 1;
            return (
              <label
                key={level.name}
                className={`inline-flex items-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-3 py-1.5 text-xs font-medium text-gray-700 ${
                  disabled ? 'cursor-default opacity-80' : 'cursor-pointer'
                }`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  aria-label={level.name}
                  disabled={disabled}
                  onClick={(event) => {
                    event.preventDefault();
                    if (disabled || lastChecked) return;
                    onMarketplaceVisibilityChange(level.name, !checked);
                  }}
                  className={`flex h-4 w-4 items-center justify-center rounded border-2 transition-all duration-200 ${
                    checked
                      ? 'border-green-500 bg-green-500'
                      : 'border-gray-300 bg-white hover:border-green-400'
                  } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
                >
                  {checked ? (
                    <svg className="h-3 w-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                      <path
                        fillRule="evenodd"
                        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                  ) : null}
                </button>
                <span>{level.name}</span>
              </label>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {renderDropdown('selling', sellingLabel, sellingPriceUnit || 'Pieces')}
        {renderDropdown('purchase', purchaseLabel, purchasePriceUnit || 'Pieces')}
      </div>
      {stockLevelPricingControl}
    </section>
  );
}
