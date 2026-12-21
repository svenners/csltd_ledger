import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UploadCloud, Files, Copy } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { cn } from '../utils/format';
import { ImportPage } from './Import';
import { Statements } from './Statements';
import { Duplicates } from './Duplicates';

type HubTab = 'register' | 'import' | 'duplicates';

export function StatementsHub({ pdfAiEnabled }: { pdfAiEnabled: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  // Preserve OAuth redirect (?drive=connected|cancelled|error) by opening Import tab
  const initialTab: HubTab =
    rawTab === 'import' || searchParams.get('drive')
      ? 'import'
      : rawTab === 'duplicates'
        ? 'duplicates'
        : 'register';

  const [tab, setTab] = useState<HubTab>(initialTab);
  const [pendingDupCount, setPendingDupCount] = useState(0);

  useEffect(() => {
    if (rawTab === 'import' || searchParams.get('drive')) setTab('import');
    else if (rawTab === 'duplicates') setTab('duplicates');
    else if (rawTab === 'register') setTab('register');
  }, [rawTab, searchParams]);

  const refreshDupCount = () => {
    apiRequest<unknown[]>('/api/duplicates')
      .then((rows) => setPendingDupCount(Array.isArray(rows) ? rows.length : 0))
      .catch(() => {});
  };

  useEffect(() => {
    refreshDupCount();
  }, [tab]);

  const switchTab = (next: HubTab) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="inline-flex flex-wrap rounded-lg border border-outline-variant bg-surface p-1" role="tablist" aria-label="Statements workspace">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'register'}
          onClick={() => switchTab('register')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded px-3.5 py-1.5 text-sm font-medium transition-colors',
            tab === 'register'
              ? 'bg-primary text-white'
              : 'text-on-surface-variant hover:bg-surface-low hover:text-on-surface'
          )}
        >
          <Files className="h-4 w-4" />
          Statement Register
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'import'}
          onClick={() => switchTab('import')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded px-3.5 py-1.5 text-sm font-medium transition-colors',
            tab === 'import'
              ? 'bg-primary text-white'
              : 'text-on-surface-variant hover:bg-surface-low hover:text-on-surface'
          )}
        >
          <UploadCloud className="h-4 w-4" />
          Import Statements
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'duplicates'}
          onClick={() => switchTab('duplicates')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded px-3.5 py-1.5 text-sm font-medium transition-colors',
            tab === 'duplicates'
              ? 'bg-primary text-white'
              : 'text-on-surface-variant hover:bg-surface-low hover:text-on-surface'
          )}
        >
          <Copy className="h-4 w-4" />
          Duplicates
          {pendingDupCount > 0 && (
            <span
              className={cn(
                'ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums',
                tab === 'duplicates'
                  ? 'bg-white/20 text-white'
                  : 'bg-warning-container text-warning'
              )}
            >
              {pendingDupCount}
            </span>
          )}
        </button>
      </div>

      {tab === 'register' && <Statements onDataChange={refreshDupCount} />}
      {tab === 'import' && <ImportPage pdfAiEnabled={pdfAiEnabled} />}
      {tab === 'duplicates' && <Duplicates />}
    </div>
  );
}
