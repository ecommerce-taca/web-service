import { useState, useEffect, useId, useRef, useCallback } from 'react';
import PropTypes from 'prop-types';
import { RotateCcw } from 'lucide-react';
import {
  buildSliderPriceFilterParams,
  clampToBounds,
  formatPriceInputDisplay,
  formatPriceVnd,
  normalizePriceRange,
  parsePriceInputText,
} from '../utils/priceRange';
import './PriceRangeFilter.css';

const SLIDER_DEBOUNCE_MS = 380;

const PriceRangeFilter = ({
  minPrice,
  maxPrice,
  bounds = null,
  isLoading = false,
  onApply,
  onReset,
}) => {
  const headingId = useId();
  const minInputId = useId();
  const maxInputId = useId();
  const statusId = useId();

  const hasBounds = Boolean(bounds && Number.isFinite(bounds.min) && Number.isFinite(bounds.max) && bounds.max > bounds.min);
  const hasActiveFilter = minPrice !== undefined || maxPrice !== undefined;

  const [draftMin, setDraftMin] = useState(() => (minPrice !== undefined ? minPrice : bounds?.min ?? 0));
  const [draftMax, setDraftMax] = useState(() => (maxPrice !== undefined ? maxPrice : bounds?.max ?? 0));
  const [minText, setMinText] = useState(() => formatPriceInputDisplay(minPrice));
  const [maxText, setMaxText] = useState(() => formatPriceInputDisplay(maxPrice));
  const [focusedField, setFocusedField] = useState(null);
  const [swapNotice, setSwapNotice] = useState('');

  const isDraggingRef = useRef(false);
  const debounceTimerRef = useRef(null);
  const draftMinRef = useRef(draftMin);
  const draftMaxRef = useRef(draftMax);
  const lastCommittedRef = useRef(`${minPrice ?? ''}|${maxPrice ?? ''}`);
  const activeBoundsKey = hasBounds ? `${bounds.min}|${bounds.max}|${bounds.step}` : 'none';
  const activeFilterKey = `${minPrice ?? ''}|${maxPrice ?? ''}`;

  useEffect(() => {
    draftMinRef.current = draftMin;
    draftMaxRef.current = draftMax;
  }, [draftMin, draftMax]);

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  // Sync local draft state when URL/filter params or data bounds update externally
  useEffect(() => {
    lastCommittedRef.current = activeFilterKey;
    if (isDraggingRef.current) return;

    const nextMinVal = minPrice !== undefined ? minPrice : bounds?.min ?? 0;
    const nextMaxVal = maxPrice !== undefined ? maxPrice : bounds?.max ?? 0;
    setDraftMin(nextMinVal);
    setDraftMax(nextMaxVal);

    if (focusedField !== 'min') {
      setMinText(formatPriceInputDisplay(minPrice));
    }
    if (focusedField !== 'max') {
      setMaxText(formatPriceInputDisplay(maxPrice));
    }
    if (!hasActiveFilter) {
      setSwapNotice('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFilterKey, activeBoundsKey]);

  // Cleanup debounce on unmount
  useEffect(() => clearDebounce, [clearDebounce]);

  const emitApply = useCallback(
    (nextMin, nextMax) => {
      const key = `${nextMin ?? ''}|${nextMax ?? ''}`;
      if (key === lastCommittedRef.current) return;
      lastCommittedRef.current = key;
      if (onApply) {
        onApply({ minPrice: nextMin, maxPrice: nextMax });
      }
    },
    [onApply]
  );

  const commitSliderValues = useCallback(
    (nextMin, nextMax) => {
      clearDebounce();
      if (!hasBounds) return;
      const params = buildSliderPriceFilterParams({
        minValue: nextMin,
        maxValue: nextMax,
        bounds,
      });
      setMinText(formatPriceInputDisplay(params.minPrice));
      setMaxText(formatPriceInputDisplay(params.maxPrice));
      setSwapNotice('');
      emitApply(params.minPrice, params.maxPrice);
    },
    [bounds, clearDebounce, emitApply, hasBounds]
  );

  const scheduleSliderCommit = useCallback(
    (nextMin, nextMax) => {
      clearDebounce();
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        commitSliderValues(nextMin, nextMax);
      }, SLIDER_DEBOUNCE_MS);
    },
    [clearDebounce, commitSliderValues]
  );

  const handleDragStart = useCallback(() => {
    isDraggingRef.current = true;
    clearDebounce();
  }, [clearDebounce]);

  const handleDragEnd = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    commitSliderValues(draftMinRef.current, draftMaxRef.current);
  }, [commitSliderValues]);

  // Ensure pointer release outside the slider track still commits once
  useEffect(() => {
    const onGlobalPointerUp = () => {
      if (isDraggingRef.current) {
        handleDragEnd();
      }
    };
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('touchend', onGlobalPointerUp);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('touchend', onGlobalPointerUp);
    };
  }, [handleDragEnd]);

  const handleMinSliderChange = (e) => {
    if (!hasBounds) return;
    const rawVal = Number(e.target.value);
    const upperLimit = Math.min(bounds.max, Number.isFinite(draftMax) ? draftMax : bounds.max);
    const nextMin = Math.max(bounds.min, Math.min(rawVal, upperLimit));
    const nextMax = Math.max(nextMin, upperLimit);
    draftMinRef.current = nextMin;
    draftMaxRef.current = nextMax;
    setDraftMin(nextMin);
    setDraftMax(nextMax);
    setMinText(nextMin <= bounds.min ? '' : formatPriceInputDisplay(nextMin));
    if (nextMax >= bounds.max) {
      setMaxText('');
    }
    setSwapNotice('');
    if (!isDraggingRef.current) {
      scheduleSliderCommit(nextMin, nextMax);
    }
  };

  const handleMaxSliderChange = (e) => {
    if (!hasBounds) return;
    const rawVal = Number(e.target.value);
    const lowerLimit = Math.max(bounds.min, Number.isFinite(draftMin) ? draftMin : bounds.min);
    const nextMax = Math.min(bounds.max, Math.max(rawVal, lowerLimit));
    const nextMin = Math.min(nextMax, lowerLimit);
    draftMinRef.current = nextMin;
    draftMaxRef.current = nextMax;
    setDraftMin(nextMin);
    setDraftMax(nextMax);
    setMaxText(nextMax >= bounds.max ? '' : formatPriceInputDisplay(nextMax));
    if (nextMin <= bounds.min) {
      setMinText('');
    }
    setSwapNotice('');
    if (!isDraggingRef.current) {
      scheduleSliderCommit(nextMin, nextMax);
    }
  };

  const commitTypedInputs = useCallback(
    (rawMinStr = minText, rawMaxStr = maxText) => {
      clearDebounce();
      const parsedMin = parsePriceInputText(rawMinStr);
      const parsedMax = parsePriceInputText(rawMaxStr);

      if (parsedMin === undefined && parsedMax === undefined) {
        setSwapNotice('');
        setMinText('');
        setMaxText('');
        if (hasBounds) {
          setDraftMin(bounds.min);
          setDraftMax(bounds.max);
        }
        emitApply(undefined, undefined);
        return;
      }

      const normalized = normalizePriceRange(parsedMin, parsedMax);
      if (normalized.swapped) {
        setSwapNotice('Giá tối thiểu lớn hơn giá tối đa — đã tự động hoán đổi.');
      } else {
        setSwapNotice('');
      }

      setMinText(formatPriceInputDisplay(normalized.minPrice));
      setMaxText(formatPriceInputDisplay(normalized.maxPrice));

      if (hasBounds) {
        setDraftMin(normalized.minPrice !== undefined ? normalized.minPrice : bounds.min);
        setDraftMax(normalized.maxPrice !== undefined ? normalized.maxPrice : bounds.max);
      }

      emitApply(normalized.minPrice, normalized.maxPrice);
    },
    [bounds, clearDebounce, emitApply, hasBounds, maxText, minText]
  );

  const handleMinInputChange = (e) => {
    const digitsOnly = e.target.value.replace(/[^\d]/g, '');
    setMinText(digitsOnly);
    setSwapNotice('');
    if (!hasBounds) return;
    const parsed = parsePriceInputText(digitsOnly);
    if (parsed !== undefined) {
      setDraftMin(parsed);
    } else {
      setDraftMin(bounds.min);
    }
  };

  const handleMaxInputChange = (e) => {
    const digitsOnly = e.target.value.replace(/[^\d]/g, '');
    setMaxText(digitsOnly);
    setSwapNotice('');
    if (!hasBounds) return;
    const parsed = parsePriceInputText(digitsOnly);
    if (parsed !== undefined) {
      setDraftMax(parsed);
    } else {
      setDraftMax(bounds.max);
    }
  };

  const handleInputKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitTypedInputs(minText, maxText);
      e.currentTarget.blur();
    }
  };

  const handleMinFocus = (e) => {
    setFocusedField('min');
    const parsed = parsePriceInputText(minText);
    setMinText(parsed !== undefined ? String(parsed) : '');
    const inputEl = e.currentTarget;
    requestAnimationFrame(() => {
      if (document.activeElement === inputEl && typeof inputEl.select === 'function') {
        inputEl.select();
      }
    });
  };

  const handleMaxFocus = (e) => {
    setFocusedField('max');
    const parsed = parsePriceInputText(maxText);
    setMaxText(parsed !== undefined ? String(parsed) : '');
    const inputEl = e.currentTarget;
    requestAnimationFrame(() => {
      if (document.activeElement === inputEl && typeof inputEl.select === 'function') {
        inputEl.select();
      }
    });
  };

  const handleInputBlur = (field, e) => {
    setFocusedField(null);
    const nextTarget = e.relatedTarget;
    if (nextTarget && nextTarget.dataset && (nextTarget.dataset.priceAction === 'reset' || nextTarget.dataset.priceAction === 'apply')) {
      return;
    }
    const parsedMin = parsePriceInputText(minText);
    const parsedMax = parsePriceInputText(maxText);
    const currentDisplay = formatPriceInputDisplay(field === 'min' ? parsedMin : parsedMax);
    if (field === 'min') {
      setMinText(currentDisplay);
    } else {
      setMaxText(currentDisplay);
    }
    const normalized = normalizePriceRange(parsedMin, parsedMax);
    const nextKey = `${normalized.minPrice ?? ''}|${normalized.maxPrice ?? ''}`;
    if (nextKey !== activeFilterKey) {
      commitTypedInputs(minText, maxText);
    }
  };

  const handleReset = () => {
    clearDebounce();
    isDraggingRef.current = false;
    setSwapNotice('');
    setMinText('');
    setMaxText('');
    if (hasBounds) {
      setDraftMin(bounds.min);
      setDraftMax(bounds.max);
    }
    lastCommittedRef.current = '|';
    if (onReset) {
      onReset();
    } else if (onApply) {
      onApply({ minPrice: undefined, maxPrice: undefined });
    }
  };

  // Visual calculations for dual-range track fill
  const thumbMin = hasBounds ? clampToBounds(draftMin, bounds) : 0;
  const thumbMax = hasBounds ? Math.max(thumbMin, clampToBounds(draftMax, bounds)) : 0;
  const span = hasBounds ? bounds.max - bounds.min : 1;
  const leftPct = hasBounds ? ((thumbMin - bounds.min) / span) * 100 : 0;
  const rightPct = hasBounds ? ((thumbMax - bounds.min) / span) * 100 : 100;
  const minOnTop = hasBounds && thumbMin >= bounds.min + span * 0.9;

  // Check if typed inputs differ from currently active filter
  const parsedMinDraft = parsePriceInputText(minText);
  const parsedMaxDraft = parsePriceInputText(maxText);
  const normalizedDraft = normalizePriceRange(parsedMinDraft, parsedMaxDraft);
  const isDraftDirty = `${normalizedDraft.minPrice ?? ''}|${normalizedDraft.maxPrice ?? ''}` !== activeFilterKey;

  return (
    <div role="group" aria-labelledby={headingId} className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4
          id={headingId}
          className="text-[12px] font-extrabold text-taca-text-main m-0 uppercase tracking-wider"
        >
          KHOẢNG GIÁ
        </h4>
        <button
          type="button"
          data-price-action="reset"
          onClick={handleReset}
          aria-pressed={!hasActiveFilter}
          className={`text-[11px] font-bold px-2 py-0.5 rounded-full border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 ${
            !hasActiveFilter
              ? 'bg-taca-primary/10 border-taca-primary/30 text-taca-primary'
              : 'bg-white border-taca-border text-taca-text-muted hover:text-taca-primary hover:border-taca-primary/40'
          }`}
        >
          Tất cả mức giá
        </button>
      </div>

      {/* Dual-range Slider */}
      {hasBounds ? (
        <div className="flex flex-col gap-1 pt-0.5">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span
              className={`truncate ${hasActiveFilter ? 'font-bold text-taca-text-main' : 'font-semibold text-taca-text-muted'}`}
              title={formatPriceVnd(thumbMin)}
            >
              {formatPriceVnd(thumbMin)}
            </span>
            <span
              className={`truncate text-right ${hasActiveFilter ? 'font-bold text-taca-text-main' : 'font-semibold text-taca-text-muted'}`}
              title={formatPriceVnd(thumbMax)}
            >
              {formatPriceVnd(thumbMax)}
            </span>
          </div>

          <div className="relative h-7 flex items-center select-none">
            {/* Base track */}
            <div className="w-full h-1 rounded-full bg-taca-border" aria-hidden="true" />
            {/* Active range fill */}
            <div
              className="absolute h-1 rounded-full bg-taca-primary transition-[left,width] duration-75"
              style={{
                left: `${Math.max(0, Math.min(100, leftPct))}%`,
                width: `${Math.max(0, Math.min(100, rightPct - leftPct))}%`,
              }}
              aria-hidden="true"
            />
            {/* Minimum range thumb */}
            <input
              type="range"
              aria-label="Giá tối thiểu"
              aria-valuemin={bounds.min}
              aria-valuemax={bounds.max}
              aria-valuenow={thumbMin}
              aria-valuetext={formatPriceVnd(thumbMin)}
              min={bounds.min}
              max={bounds.max}
              step={bounds.step}
              value={thumbMin}
              onChange={handleMinSliderChange}
              onPointerDown={handleDragStart}
              onMouseDown={handleDragStart}
              onTouchStart={handleDragStart}
              onPointerUp={handleDragEnd}
              onMouseUp={handleDragEnd}
              onTouchEnd={handleDragEnd}
              className={`taca-dual-range-input absolute inset-x-0 w-full h-7 ${
                minOnTop ? 'z-30' : 'z-20'
              }`}
            />
            {/* Maximum range thumb */}
            <input
              type="range"
              aria-label="Giá tối đa"
              aria-valuemin={bounds.min}
              aria-valuemax={bounds.max}
              aria-valuenow={thumbMax}
              aria-valuetext={formatPriceVnd(thumbMax)}
              min={bounds.min}
              max={bounds.max}
              step={bounds.step}
              value={thumbMax}
              onChange={handleMaxSliderChange}
              onPointerDown={handleDragStart}
              onMouseDown={handleDragStart}
              onTouchStart={handleDragStart}
              onPointerUp={handleDragEnd}
              onMouseUp={handleDragEnd}
              onTouchEnd={handleDragEnd}
              className={`taca-dual-range-input taca-dual-range-input-max absolute inset-x-0 w-full h-7 ${
                minOnTop ? 'z-20' : 'z-30'
              }`}
            />
          </div>

          {(thumbMin > bounds.min || thumbMax < bounds.max) && (
            <div className="flex items-center justify-between text-[10px] text-taca-text-muted/80 tabular-nums -mt-1">
              <span>{formatPriceVnd(bounds.min)}</span>
              <span>{formatPriceVnd(bounds.max)}</span>
            </div>
          )}
        </div>
      ) : isLoading ? (
        <div className="py-2 flex flex-col gap-2 animate-pulse" aria-hidden="true">
          <div className="flex justify-between">
            <div className="h-3 w-16 rounded bg-taca-surface" />
            <div className="h-3 w-16 rounded bg-taca-surface" />
          </div>
          <div className="h-1.5 w-full rounded-full bg-taca-surface" />
        </div>
      ) : (
        <p className="text-[11px] text-taca-text-muted m-0 py-1 leading-relaxed">
          Chưa đủ dữ liệu giá để hiển thị thanh trượt. Bạn vẫn có thể nhập khoảng giá bên dưới.
        </p>
      )}

      {/* Exact Min / Max Inputs */}
      <div className="flex flex-col gap-2 pt-0.5">
        <div className="flex items-center gap-2">
          <label
            htmlFor={minInputId}
            className="text-[12px] font-semibold text-taca-text-muted w-[48px] shrink-0"
          >
            Giá từ
          </label>
          <div className="relative flex-1 min-w-0">
            <input
              id={minInputId}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={minText}
              onChange={handleMinInputChange}
              onFocus={handleMinFocus}
              onBlur={(e) => handleInputBlur('min', e)}
              onKeyDown={handleInputKeyDown}
              placeholder={hasBounds ? formatPriceInputDisplay(bounds.min) : 'Tối thiểu'}
              aria-describedby={swapNotice ? statusId : undefined}
              className="w-full pl-2.5 pr-6 py-1.5 text-[12px] font-semibold tabular-nums text-taca-text-main bg-white border border-taca-border rounded-[8px] focus:outline-none focus:border-taca-primary focus:ring-2 focus:ring-taca-primary/20 transition-colors"
            />
            <span
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-taca-text-muted pointer-events-none"
              aria-hidden="true"
            >
              đ
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor={maxInputId}
            className="text-[12px] font-semibold text-taca-text-muted w-[48px] shrink-0"
          >
            Đến
          </label>
          <div className="relative flex-1 min-w-0">
            <input
              id={maxInputId}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={maxText}
              onChange={handleMaxInputChange}
              onFocus={handleMaxFocus}
              onBlur={(e) => handleInputBlur('max', e)}
              onKeyDown={handleInputKeyDown}
              placeholder={hasBounds ? formatPriceInputDisplay(bounds.max) : 'Tối đa'}
              aria-describedby={swapNotice ? statusId : undefined}
              className="w-full pl-2.5 pr-6 py-1.5 text-[12px] font-semibold tabular-nums text-taca-text-main bg-white border border-taca-border rounded-[8px] focus:outline-none focus:border-taca-primary focus:ring-2 focus:ring-taca-primary/20 transition-colors"
            />
            <span
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-taca-text-muted pointer-events-none"
              aria-hidden="true"
            >
              đ
            </span>
          </div>
        </div>
      </div>

      {swapNotice && (
        <p
          id={statusId}
          role="status"
          aria-live="polite"
          className="text-[11px] font-medium text-taca-primary bg-taca-primary/5 border border-taca-primary/20 rounded-[8px] px-2.5 py-1.5 m-0 leading-snug"
        >
          {swapNotice}
        </p>
      )}

      {/* Action Buttons */}
      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          data-price-action="apply"
          onClick={() => commitTypedInputs(minText, maxText)}
          className={`flex-1 py-1.5 px-3 text-[12px] font-bold rounded-[8px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30 ${
            isDraftDirty
              ? 'bg-taca-primary text-white hover:bg-taca-primary-hover border border-transparent shadow-xs'
              : 'bg-taca-primary/10 text-taca-primary hover:bg-taca-primary/15 border border-taca-primary/20'
          }`}
        >
          Áp dụng
        </button>
        {(hasActiveFilter || isDraftDirty) && (
          <button
            type="button"
            data-price-action="reset"
            onClick={handleReset}
            className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 text-[12px] font-bold rounded-[8px] bg-white text-taca-text-muted border border-taca-border hover:text-taca-sale hover:border-taca-sale/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Đặt lại</span>
          </button>
        )}
      </div>
    </div>
  );
};

PriceRangeFilter.propTypes = {
  minPrice: PropTypes.number,
  maxPrice: PropTypes.number,
  bounds: PropTypes.shape({
    min: PropTypes.number.isRequired,
    max: PropTypes.number.isRequired,
    step: PropTypes.number.isRequired,
    source: PropTypes.string,
  }),
  isLoading: PropTypes.bool,
  onApply: PropTypes.func,
  onReset: PropTypes.func,
};

export default PriceRangeFilter;
