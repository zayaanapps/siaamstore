import React from 'react';
import { ScanBarcode, ShoppingBag, ShoppingCart } from 'lucide-react';
import { AppLanguage } from '../types/dokan';

interface NewSaleLauncherCardProps {
  title: string;
  language: AppLanguage;
  onManualClick: () => void;
  onBarcodeClick: () => void;
}

export const NewSaleLauncherCard: React.FC<NewSaleLauncherCardProps> = ({
  title,
  language,
  onManualClick,
  onBarcodeClick,
}) => {
  const isBengali = language === AppLanguage.BENGALI;

  return (
    <div className="w-full rounded-[16px] overflow-hidden border-[1.5px] border-[#00965E]/85 dark:border-emerald-700/80 shadow-md bg-white dark:bg-slate-800">
      {/* Compact New Sale Header */}
      <button
        type="button"
        onClick={onManualClick}
        className="w-full py-2 px-3.5 bg-[#00B368] hover:bg-[#059658] active:bg-[#047857] text-white font-extrabold text-[14px] flex items-center justify-center gap-2 transition cursor-pointer"
      >
        <ShoppingCart className="w-4 h-4 shrink-0" />
        <span>{title}</span>
      </button>

      {/* Two options at Left & Right directly below Header: Manual | Barcode */}
      <div className="grid grid-cols-2 divide-x divide-[#CBEAD9] dark:divide-slate-700 border-t border-emerald-200/70 dark:border-slate-700">
        <button
          type="button"
          onClick={onManualClick}
          className="py-2.5 px-3 bg-white dark:bg-slate-800 hover:bg-emerald-50/70 dark:hover:bg-slate-700/70 active:scale-[0.99] text-slate-800 dark:text-slate-100 font-extrabold text-[13.5px] flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <ShoppingBag className="w-4 h-4 text-[#00965E] dark:text-[#34D399] shrink-0" />
          <span>{isBengali ? 'ম্যানুয়াল' : 'Manual'}</span>
        </button>

        <button
          type="button"
          onClick={onBarcodeClick}
          className="py-2.5 px-3 bg-emerald-50/50 dark:bg-emerald-950/35 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/45 active:scale-[0.99] text-[#00965E] dark:text-[#34D399] font-extrabold text-[13.5px] flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <ScanBarcode className="w-4 h-4 shrink-0" />
          <span>{isBengali ? 'বারকোড' : 'Barcode'}</span>
        </button>
      </div>
    </div>
  );
};
