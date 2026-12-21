import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '../../utils/format';
import type { Category } from '../../types';

interface ExtraOption {
  value: string;
  label: string;
}

interface CategorySelectProps {
  id?: string;
  ariaLabel?: string;
  categories: Category[];
  value: string | number | null | undefined;
  onChange: (value: string) => void;
  disabled?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  emptyValue?: string;
  extraOptions?: ExtraOption[];
  showVat?: boolean;
  compact?: boolean;
  highlightEmpty?: boolean;
  className?: string;
  placeholder?: string;
}

interface MenuItem {
  value: string;
  label: string;
  sublabel?: string;
  code?: string;
}

export function CategorySelect({
  id,
  ariaLabel,
  categories,
  value,
  onChange,
  disabled = false,
  allowEmpty = true,
  emptyLabel = '— Uncategorized —',
  emptyValue = '',
  extraOptions = [],
  showVat = false,
  compact = false,
  highlightEmpty = false,
  className,
  placeholder,
}: CategorySelectProps) {
  const stringValue = value === null || value === undefined ? '' : String(value);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; openUp: boolean }>({
    top: 0,
    left: 0,
    width: 260,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedLabel = useMemo(() => {
    const extra = extraOptions.find((o) => o.value === stringValue);
    if (extra) return extra.label;
    if (stringValue === emptyValue && allowEmpty) return placeholder || emptyLabel;
    const cat = categories.find((c) => String(c.id) === stringValue);
    if (!cat) return placeholder || emptyLabel;
    return showVat ? `${cat.code} · ${cat.name} (${cat.default_vat}%)` : `${cat.code} · ${cat.name}`;
  }, [categories, stringValue, extraOptions, emptyValue, allowEmpty, emptyLabel, placeholder, showVat]);

  const items = useMemo<MenuItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: MenuItem[] = [];

    for (const opt of extraOptions) {
      if (!q || opt.label.toLowerCase().includes(q)) {
        list.push({ value: opt.value, label: opt.label });
      }
    }

    if (allowEmpty && (!q || emptyLabel.toLowerCase().includes(q) || 'uncategorized'.includes(q) || 'none'.includes(q))) {
      list.push({ value: emptyValue, label: emptyLabel });
    }

    for (const c of categories) {
      const text = `${c.code} ${c.name} ${c.type ?? ''} ${c.vat_treatment ?? ''}`.toLowerCase();
      if (!q || text.includes(q)) {
        list.push({
          value: String(c.id),
          code: c.code,
          label: showVat ? `${c.name} (${c.default_vat}%)` : c.name,
          sublabel: c.type || undefined,
        });
      }
    }

    return list;
  }, [categories, extraOptions, allowEmpty, emptyLabel, emptyValue, query, showVat]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 280);
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = 300;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    let left = rect.left;
    if (left + menuWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - menuWidth - 8);
    }
    setCoords({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left,
      width: menuWidth,
      openUp,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = items.findIndex((item) => item.value === stringValue);
    setActiveIndex(idx >= 0 ? idx : 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      searchRef.current?.focus();
    }, 0);

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setQuery('');
    };

    const handleScrollOrResize = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    if (activeIndex >= items.length) {
      setActiveIndex(Math.max(0, items.length - 1));
    }
  }, [items.length, activeIndex]);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery('');
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev - 1 + items.length) % items.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = items[activeIndex];
      if (item) handleSelect(item.value);
    }
  };

  const isEmpty = !stringValue || stringValue === emptyValue;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => {
            if (prev) setQuery('');
            return !prev;
          });
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          'inline-flex items-center justify-between gap-1.5 rounded border text-left transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60',
          compact ? 'px-2 py-1 text-xs' : 'w-full px-3 py-1.5 text-sm',
          highlightEmpty && isEmpty
            ? 'border-warning bg-warning-container/40 text-on-surface'
            : 'border-outline-variant bg-surface text-on-surface hover:bg-surface-low/60',
          className
        )}
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-on-surface-variant" />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="dialog"
            aria-label="Search categories"
            style={{
              position: 'fixed',
              top: coords.openUp ? undefined : coords.top,
              bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
            }}
            className="overflow-hidden rounded-lg border border-outline-variant bg-surface shadow-xl"
            onKeyDown={handleKeyDown}
          >
            <div className="flex items-center gap-2 border-b border-outline-variant bg-surface-low/50 px-2.5 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-on-surface-variant" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Search code or name..."
                aria-label="Filter categories"
                className="w-full bg-transparent text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none"
              />
            </div>

            <ul role="listbox" className="max-h-60 overflow-y-auto py-1">
              {items.length === 0 ? (
                <li className="px-3 py-3 text-center text-xs text-on-surface-variant">
                  No matching categories
                </li>
              ) : (
                items.map((item, idx) => {
                  const selected = item.value === stringValue;
                  const active = idx === activeIndex;
                  return (
                    <li
                      key={`${item.value}-${idx}`}
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelect(item.value);
                      }}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-xs',
                        active ? 'bg-surface-low text-on-surface' : 'text-on-surface',
                        selected && 'font-semibold text-primary'
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {item.code && (
                          <span className="shrink-0 font-mono text-[11px] font-semibold text-on-surface-variant">
                            {item.code}
                          </span>
                        )}
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {item.sublabel && (
                          <span className="rounded bg-surface-low px-1 py-0.5 text-[10px] text-on-surface-variant">
                            {item.sublabel}
                          </span>
                        )}
                        {selected && <Check className="h-3.5 w-3.5 text-primary" />}
                      </span>
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          document.body
        )}
    </>
  );
}
