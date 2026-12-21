import React, { useEffect, useState } from 'react';
import { Folder, FileSpreadsheet, FileText, Search, Unlink, ChevronRight, RefreshCw } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatDateUK, formatFileSize } from '../utils/format';
import { Modal } from './ui/Modal';
import { StatusBadge } from './ui/ConfirmDialog';
import { useToast } from './ui/Toast';

interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  size: number | null;
  modifiedTime: string | null;
}

interface DriveListResponse {
  items: DriveItem[];
  nextPageToken: string | null;
  folderName: string;
}

export function GoogleDriveBrowser({
  open,
  onClose,
  connectedEmail,
  onSelectFiles,
  onDisconnected,
}: {
  open: boolean;
  onClose: () => void;
  connectedEmail: string | null;
  onSelectFiles: (files: Array<{ fileId: string; fileName: string }>) => void;
  onDisconnected: () => void;
}) {
  const { notify } = useToast();
  const [breadcrumbs, setBreadcrumbs] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [items, setItems] = useState<DriveItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Map<string, string>>(new Map());

  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const loadFiles = async (pageToken?: string, signal?: AbortSignal) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ folderId: currentFolder.id });
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (pageToken) qs.set('pageToken', pageToken);

      const res = await apiRequest<DriveListResponse>(`/api/drive/files?${qs.toString()}`, { signal });
      setItems((prev) => (pageToken ? [...prev, ...res.items] : res.items));
      setNextPageToken(res.nextPageToken);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        notify(err instanceof Error ? err.message : 'Failed to list Google Drive files.', 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    loadFiles(undefined, controller.signal);
    return () => controller.abort();
  }, [open, currentFolder.id, debouncedSearch]);

  useEffect(() => {
    if (!open) setSelected(new Map());
  }, [open]);

  const handleDisconnect = async () => {
    try {
      await apiRequest('/api/drive/disconnect', { method: 'POST' });
      notify('Google Drive disconnected', 'success');
      onDisconnected();
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to disconnect.', 'error');
    }
  };

  const getBadge = (mime: string, name: string) => {
    if (mime === 'application/vnd.google-apps.spreadsheet') return 'Sheet → CSV';
    if (mime === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) return 'PDF';
    if (name.toLowerCase().endsWith('.xlsx')) return 'XLSX';
    return 'CSV';
  };

  const fileItems = items.filter((i) => !i.isFolder);
  const allVisibleSelected =
    fileItems.length > 0 && fileItems.every((f) => selected.has(f.id));

  const toggleFile = (item: DriveItem) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, item.name);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (allVisibleSelected) {
        for (const f of fileItems) next.delete(f.id);
      } else {
        for (const f of fileItems) next.set(f.id, f.name);
      }
      return next;
    });
  };

  const commitSelection = () => {
    if (selected.size === 0) return;
    const list = Array.from(selected.entries()).map(([fileId, fileName]) => ({
      fileId,
      fileName,
    }));
    onSelectFiles(list);
    setSelected(new Map());
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import from Google Drive"
      description={connectedEmail ? `Connected as ${connectedEmail} (read-only access)` : 'Read-only access'}
      size="lg"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
            <label htmlFor="drive-search" className="sr-only">
              Search Google Drive
            </label>
            <input
              id="drive-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search CSV, XLSX, PDF, or Sheets..."
              className="w-full rounded border border-outline-variant bg-surface py-1.5 pr-3 pl-8 text-sm focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadFiles()}
              aria-label="Refresh Drive folder"
              className="rounded border border-outline-variant bg-surface p-1.5 text-on-surface-variant hover:bg-surface-low"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-medium text-error hover:bg-error-container"
            >
              <Unlink className="h-3.5 w-3.5" /> Disconnect
            </button>
          </div>
        </div>

        {/* Breadcrumbs + Select all */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!debouncedSearch.trim() ? (
            <nav aria-label="Google Drive folders" className="flex flex-wrap items-center gap-1 text-xs text-on-surface-variant">
              {breadcrumbs.map((b, i) => (
                <React.Fragment key={b.id}>
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5" />}
                  <button
                    type="button"
                    onClick={() => setBreadcrumbs((prev) => prev.slice(0, i + 1))}
                    className={
                      i === breadcrumbs.length - 1
                        ? 'font-semibold text-on-surface'
                        : 'hover:text-primary hover:underline'
                    }
                  >
                    {b.name}
                  </button>
                </React.Fragment>
              ))}
            </nav>
          ) : (
            <span className="text-xs text-on-surface-variant">Search results</span>
          )}

          {fileItems.length > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-on-surface-variant">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleAllVisible}
              />
              Select all ({fileItems.length})
            </label>
          )}
        </div>

        {/* File & Folder list */}
        <div className="max-h-96 overflow-y-auto rounded border border-outline-variant">
          {loading && items.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-on-surface-variant">
              Loading Google Drive...
            </div>
          ) : items.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-on-surface-variant">
              No folders or supported statement files found here.
            </div>
          ) : (
            <ul className="divide-y divide-outline-variant/60">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-surface-low/60"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {!item.isFolder ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.name}`}
                        checked={selected.has(item.id)}
                        onChange={() => toggleFile(item)}
                      />
                    ) : (
                      <span className="inline-block w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {item.isFolder ? (
                      <Folder className="h-4 w-4 shrink-0 text-primary" />
                    ) : item.mimeType === 'application/pdf' ? (
                      <FileText className="h-4 w-4 shrink-0 text-error" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-secondary" />
                    )}
                    <div className="min-w-0">
                      {item.isFolder ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchInput('');
                            setBreadcrumbs((prev) => [...prev, { id: item.id, name: item.name }]);
                          }}
                          className="truncate font-medium text-on-surface hover:text-primary hover:underline"
                        >
                          {item.name}
                        </button>
                      ) : (
                        <div className="truncate font-medium text-on-surface">{item.name}</div>
                      )}
                      {!item.isFolder && (
                        <div className="text-[11px] text-on-surface-variant">
                          {formatDateUK(item.modifiedTime)}
                          {item.size ? ` · ${formatFileSize(item.size)}` : ''}
                        </div>
                      )}
                    </div>
                  </div>

                  {item.isFolder ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setBreadcrumbs((prev) => [...prev, { id: item.id, name: item.name }]);
                      }}
                      className="shrink-0 text-xs font-medium text-primary hover:underline"
                    >
                      Open
                    </button>
                  ) : (
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge label={getBadge(item.mimeType, item.name)} />
                      <button
                        type="button"
                        onClick={() => {
                          onSelectFiles([{ fileId: item.id, fileName: item.name }]);
                          onClose();
                        }}
                        className="rounded border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface hover:bg-surface-low"
                      >
                        Load
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div>
            {nextPageToken && (
              <button
                type="button"
                disabled={loading}
                onClick={() => loadFiles(nextPageToken)}
                className="rounded border border-outline-variant bg-surface px-3.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-low disabled:opacity-60"
              >
                {loading ? 'Loading...' : 'Load more files'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-low"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={commitSelection}
              className="rounded bg-primary px-4 py-1.5 text-xs font-medium text-white hover:bg-primary-container disabled:opacity-50"
            >
              Load selected ({selected.size})
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
