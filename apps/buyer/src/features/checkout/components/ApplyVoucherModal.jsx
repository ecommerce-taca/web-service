import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import { AlertBanner, Modal, Button } from '@taca/ui-components';
import { Check, Ticket, AlertCircle, Truck } from 'lucide-react';
import { voucherApi, normalizeVoucher } from '../../account/services/voucher.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const VOUCHER_REASON_LABELS = {
  EXPIRED: 'Mã giảm giá đã hết hạn sử dụng',
  NOT_STARTED: 'Mã giảm giá chưa đến thời gian áp dụng',
  MIN_ORDER_NOT_MET: 'Đơn hàng chưa đạt giá trị tối thiểu',
  USAGE_LIMIT_REACHED: 'Mã giảm giá đã hết lượt sử dụng',
  SCOPE_MISMATCH: 'Không áp dụng cho cửa hàng hoặc sản phẩm trong đơn này',
  ALREADY_USED: 'Bạn đã sử dụng mã giảm giá này trước đó',
  NOT_FOUND: 'Mã voucher không tồn tại trong hệ thống',
  CART_REQUIRED: 'Vui lòng đồng bộ giỏ hàng trước khi kiểm tra mã giảm giá',
  AMBIGUOUS_CODE: 'Có nhiều shop dùng trùng mã này. Vui lòng chọn trực tiếp từ danh sách bên dưới.',
};

const computeEstimatedDiscount = (voucher, { subtotal = 0, shippingFee = 0, shopSubtotals = null } = {}) => {
  if (!voucher) return 0;
  if (voucher.server_discount_amount !== null && voucher.server_discount_amount !== undefined && voucher.eligible === true) {
    return voucher.scope === 'FREESHIP'
      ? Math.min(shippingFee, Number(voucher.server_discount_amount) || 0)
      : Math.min(subtotal, Number(voucher.server_discount_amount) || 0);
  }
  const baseSubtotal =
    voucher.scope === 'SHOP' && shopSubtotals && voucher.shop_id && shopSubtotals[voucher.shop_id] !== undefined
      ? Math.max(0, Number(shopSubtotals[voucher.shop_id]) || 0)
      : Math.max(0, Number(subtotal) || 0);

  if (voucher.scope === 'FREESHIP') {
    if (voucher.discount_type === 'PERCENT') {
      const raw = Math.round((Math.max(0, Number(shippingFee) || 0) * (Number(voucher.value) || 0)) / 100);
      const capped = voucher.max_discount ? Math.min(raw, Number(voucher.max_discount)) : raw;
      return Math.min(Math.max(0, Number(shippingFee) || 0), capped);
    }
    const cap = voucher.max_discount ?? (voucher.value > 0 ? voucher.value : shippingFee);
    return Math.min(Math.max(0, Number(shippingFee) || 0), Math.max(0, Number(cap) || 0));
  }
  if (voucher.discount_type === 'PERCENT') {
    const raw = Math.round((baseSubtotal * (Number(voucher.value) || 0)) / 100);
    return Math.min(baseSubtotal, voucher.max_discount ? Math.min(raw, Number(voucher.max_discount)) : raw);
  }
  return Math.min(baseSubtotal, Math.max(0, Number(voucher.value ?? voucher.discount_amount) || 0));
};

const evaluateEligibility = (voucher, { subtotal = 0, shopSubtotals = null } = {}) => {
  if (!voucher) return { eligible: false, reasonText: '' };
  if (voucher.eligible === false) {
    return {
      eligible: false,
      reasonText:
        VOUCHER_REASON_LABELS[voucher.ineligible_reason] || 'Mã giảm giá không đủ điều kiện áp dụng',
    };
  }
  if (voucher.starts_at && new Date(voucher.starts_at).getTime() > Date.now()) {
    return { eligible: false, reasonText: VOUCHER_REASON_LABELS.NOT_STARTED };
  }
  if (voucher.expires_at && new Date(voucher.expires_at).getTime() < Date.now()) {
    return { eligible: false, reasonText: VOUCHER_REASON_LABELS.EXPIRED };
  }
  if (voucher.scope === 'SHOP' && shopSubtotals && voucher.shop_id) {
    const shopSub = shopSubtotals[voucher.shop_id];
    if (shopSub === undefined) {
      return { eligible: false, reasonText: VOUCHER_REASON_LABELS.SCOPE_MISMATCH };
    }
    if (voucher.min_order > 0 && shopSub < voucher.min_order) {
      return {
        eligible: false,
        reasonText: `Đơn shop tối thiểu ${new Intl.NumberFormat('vi-VN').format(voucher.min_order)} ₫`,
      };
    }
  } else if (voucher.min_order > 0 && subtotal < voucher.min_order) {
    return {
      eligible: false,
      reasonText: `Chưa đủ đơn tối thiểu ${new Intl.NumberFormat('vi-VN').format(voucher.min_order)} ₫`,
    };
  }
  return { eligible: true, reasonText: '' };
};

const formatVoucherBadgeValue = (v) => {
  if (v.discount_type === 'PERCENT') {
    return `${v.value}%`;
  }
  if (v.scope === 'FREESHIP') {
    const cap = v.max_discount ?? v.value ?? v.discount_amount ?? 0;
    return cap > 0 ? `${new Intl.NumberFormat('vi-VN').format(cap)} ₫` : 'Miễn phí';
  }
  return `${new Intl.NumberFormat('vi-VN').format(v.value ?? v.discount_amount ?? 0)} ₫`;
};

export default function ApplyVoucherModal({ 
  isOpen, 
  onClose, 
  selectedShopVoucher = null,
  selectedShopVouchers = null,
  selectedTacaVoucher = null,
  selectedFreeshipVoucher = null,
  onApplyVouchers,
  subtotal = 0,
  shippingFee = 30000,
  cartId = null,
  itemIds = [],
  shopSubtotals = null,
}) {
  const [vouchers, setVouchers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [degradedFreeshipFallback, setDegradedFreeshipFallback] = useState(false);
  const [inputCode, setInputCode] = useState('');
  const [validatingCode, setValidatingCode] = useState(false);
  const [codeMessage, setCodeMessage] = useState(null);
  const [ambiguousCandidates, setAmbiguousCandidates] = useState([]);
  const listAbortRef = useRef(null);
  const validateAbortRef = useRef(null);
  const isMountedRef = useRef(true);
  const wasOpenRef = useRef(false);
  const voucherCacheRef = useRef(new Map());

  const itemIdsKey = useMemo(
    () => (Array.isArray(itemIds) ? itemIds.map(String).filter(Boolean).join(',') : ''),
    [itemIds]
  );

  const buildInitialShopMap = useCallback(() => {
    const list = Array.isArray(selectedShopVouchers) && selectedShopVouchers.length > 0
      ? selectedShopVouchers
      : selectedShopVoucher
        ? [selectedShopVoucher]
        : [];
    const next = {};
    list.forEach((raw) => {
      if (!raw) return;
      const v = normalizeVoucher(raw);
      next[v.slotKey] = v;
    });
    return next;
  }, [selectedShopVoucher, selectedShopVouchers]);

  // Trạng thái tạm thời khi người dùng đang chọn trong modal (1 SHOP mỗi shop_id, 1 PLATFORM, 1 FREESHIP)
  const [tempShopVouchersMap, setTempShopVouchersMap] = useState(buildInitialShopMap);
  const [tempTacaVoucher, setTempTacaVoucher] = useState(selectedTacaVoucher);
  const [tempFreeshipVoucher, setTempFreeshipVoucher] = useState(selectedFreeshipVoucher);

  const loadActiveVouchers = useCallback(async ({ forceRefresh = false } = {}) => {
    const cacheKey = `${cartId || ''}|${itemIdsKey}`;
    const cached = voucherCacheRef.current.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.ts < 60 * 1000) {
      setVouchers(cached.items);
      setDegradedFreeshipFallback(Boolean(cached.degradedFreeship));
      setFetchError('');
      setLoading(false);
      return;
    }

    if (listAbortRef.current) {
      listAbortRef.current.abort();
    }
    const controller = new AbortController();
    listAbortRef.current = controller;

    setLoading(true);
    setFetchError('');
    try {
      const cleanItemIds = itemIdsKey ? itemIdsKey.split(',') : [];
      const res = await voucherApi.getVouchers(
        {
          status: 'AVAILABLE',
          size: 50,
          ...(cartId ? { cart_id: String(cartId) } : {}),
          ...(cleanItemIds.length > 0 ? { item_ids: cleanItemIds } : {}),
        },
        { signal: controller.signal }
      );
      if (!isMountedRef.current || controller.signal.aborted) return;
      const list = res.data?.data || res.data || [];
      const degradedFreeship = Boolean(
        res?.meta?.degraded_freeship_fallback || res.data?.meta?.degraded_freeship_fallback
      );
      const normalized = Array.isArray(list) ? list.map(normalizeVoucher) : [];
      voucherCacheRef.current.set(cacheKey, {
        items: normalized,
        degradedFreeship,
        ts: Date.now(),
      });
      setDegradedFreeshipFallback(degradedFreeship);
      setVouchers(normalized);
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || !isMountedRef.current) return;
      setFetchError(getSafeErrorMessage(err, 'Không thể tải danh sách voucher. Vui lòng thử lại.'));
    } finally {
      if (isMountedRef.current && listAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [cartId, itemIdsKey]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      listAbortRef.current?.abort();
      validateAbortRef.current?.abort();
    };
  }, []);

  // Đồng bộ lại lựa chọn tạm khi modal chuyển từ đóng -> mở
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setTempShopVouchersMap(buildInitialShopMap());
      setTempTacaVoucher(selectedTacaVoucher ? normalizeVoucher(selectedTacaVoucher) : null);
      setTempFreeshipVoucher(selectedFreeshipVoucher ? normalizeVoucher(selectedFreeshipVoucher) : null);
      setInputCode('');
      setCodeMessage(null);
      setAmbiguousCandidates([]);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, buildInitialShopMap, selectedTacaVoucher, selectedFreeshipVoucher]);

  // Luôn tải mới khi mở modal để phản ánh đúng quota/hiệu lực/lượt dùng từ server
  useEffect(() => {
    if (isOpen) {
      loadActiveVouchers({ forceRefresh: true });
    } else {
      listAbortRef.current?.abort();
      validateAbortRef.current?.abort();
    }
  }, [isOpen, loadActiveVouchers]);

  // Phân loại voucher theo 3 slots chuẩn Backend: SHOP, PLATFORM, FREESHIP (không dựa vào chuỗi "FREESHIP" trong code)
  const shopVouchers = useMemo(
    () => vouchers.filter((v) => v.scope === 'SHOP'),
    [vouchers]
  );

  const tacaVouchers = useMemo(
    () => vouchers.filter((v) => v.scope === 'PLATFORM'),
    [vouchers]
  );

  const freeshipVouchers = useMemo(
    () => vouchers.filter((v) => v.scope === 'FREESHIP'),
    [vouchers]
  );

  // Toggle chọn hoặc BỎ CHỌN voucher cửa hàng theo từng shop_id (slotKey)
  const handleToggleShopVoucher = (voucher) => {
    const slotKey = voucher.slotKey || `SHOP:${voucher.shop_id || 'DEFAULT'}`;
    setTempShopVouchersMap((prev) => {
      const current = prev[slotKey];
      const next = { ...prev };
      if (current && (current.id === voucher.id || current.code === voucher.code)) {
        delete next[slotKey];
      } else {
        next[slotKey] = voucher;
      }
      return next;
    });
  };

  // Toggle chọn hoặc BỎ CHỌN voucher Taca sàn
  const handleToggleTacaVoucher = (voucher) => {
    if (tempTacaVoucher && (tempTacaVoucher.id === voucher.id || tempTacaVoucher.code === voucher.code)) {
      setTempTacaVoucher(null);
    } else {
      setTempTacaVoucher(voucher);
    }
  };

  // Toggle chọn hoặc BỎ CHỌN voucher miễn phí vận chuyển
  const handleToggleFreeshipVoucher = (voucher) => {
    if (tempFreeshipVoucher && (tempFreeshipVoucher.id === voucher.id || tempFreeshipVoucher.code === voucher.code)) {
      setTempFreeshipVoucher(null);
    } else {
      setTempFreeshipVoucher(voucher);
    }
  };

  // Xử lý nhập mã voucher thủ công thông qua GET /vouchers/validate (voucher.md §3.1)
  const handleApplyInputCode = async (targetShopId = null) => {
    const cleanCode = inputCode.trim().toUpperCase();
    if (!cleanCode || validatingCode) return;

    if (validateAbortRef.current) {
      validateAbortRef.current.abort();
    }
    const controller = new AbortController();
    validateAbortRef.current = controller;

    setValidatingCode(true);
    setCodeMessage(null);
    setAmbiguousCandidates([]);
    try {
      const res = await voucherApi.validateVoucher(cleanCode, {
        cartId: cartId || undefined,
        shopId: targetShopId || undefined,
        itemIds,
        signal: controller.signal,
      });
      if (!isMountedRef.current || controller.signal.aborted) return;

      const data = res?.data || res || {};
      if (!data.valid) {
        if (
          data.reason === 'AMBIGUOUS_CODE' &&
          Array.isArray(data.candidates) &&
          data.candidates.length > 0
        ) {
          setAmbiguousCandidates(data.candidates);
        }
        const reasonText =
          VOUCHER_REASON_LABELS[data.reason] ||
          data.message ||
          'Mã voucher không hợp lệ hoặc chưa đủ điều kiện áp dụng.';
        setCodeMessage({ type: 'error', text: reasonText });
        return;
      }

      const found = normalizeVoucher(data.voucher || data);
      const eligibility = evaluateEligibility(found, { subtotal, shopSubtotals });
      if (!eligibility.eligible) {
        setCodeMessage({ type: 'error', text: eligibility.reasonText });
        return;
      }

      if (found.scope === 'FREESHIP') {
        setTempFreeshipVoucher(found);
        setCodeMessage({ type: 'success', text: `Đã áp dụng mã miễn phí vận chuyển ${found.code}!` });
      } else if (found.scope === 'SHOP') {
        const slotKey = found.slotKey || `SHOP:${found.shop_id || 'DEFAULT'}`;
        setTempShopVouchersMap((prev) => ({ ...prev, [slotKey]: found }));
        setCodeMessage({ type: 'success', text: `Đã áp dụng mã giảm giá cửa hàng ${found.code}!` });
      } else {
        setTempTacaVoucher(found);
        setCodeMessage({ type: 'success', text: `Đã áp dụng mã giảm giá Taca ${found.code}!` });
      }
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || !isMountedRef.current) return;
      setCodeMessage({
        type: 'error',
        text: getSafeErrorMessage(err, 'Không thể kiểm tra mã voucher lúc này. Vui lòng thử lại.'),
      });
    } finally {
      if (isMountedRef.current && validateAbortRef.current === controller) {
        setValidatingCode(false);
      }
    }
  };

  const tempShopVouchersList = useMemo(
    () => Object.values(tempShopVouchersMap).filter(Boolean),
    [tempShopVouchersMap]
  );

  // Tính ước tính số tiền tiết kiệm theo đúng thứ tự backend: shop -> platform (trên phần sau shop) -> freeship
  const totalSavings = useMemo(() => {
    let totalShopDiscount = 0;
    tempShopVouchersList.forEach((v) => {
      totalShopDiscount += computeEstimatedDiscount(v, { subtotal, shippingFee, shopSubtotals });
    });
    const platformBase = Math.max(0, subtotal - totalShopDiscount);
    const platformDiscount = tempTacaVoucher
      ? computeEstimatedDiscount(tempTacaVoucher, { subtotal: platformBase, shippingFee, shopSubtotals })
      : 0;
    const freeshipDiscount = tempFreeshipVoucher
      ? computeEstimatedDiscount(tempFreeshipVoucher, { subtotal, shippingFee, shopSubtotals })
      : 0;
    return totalShopDiscount + platformDiscount + freeshipDiscount;
  }, [tempShopVouchersList, tempTacaVoucher, tempFreeshipVoucher, subtotal, shippingFee, shopSubtotals]);

  const selectedCount = tempShopVouchersList.length + (tempTacaVoucher ? 1 : 0) + (tempFreeshipVoucher ? 1 : 0);

  const handleConfirm = () => {
    if (onApplyVouchers) {
      onApplyVouchers({
        shopVoucher: tempShopVouchersList[0] || null,
        shopVouchers: tempShopVouchersList,
        tacaVoucher: tempTacaVoucher,
        freeshipVoucher: tempFreeshipVoucher,
      });
    }
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="CHỌN VOUCHER GIẢM GIÁ" width="max-w-2xl">
      <div className="p-2 sm:p-4">
        <p className="text-[12px] text-taca-text-muted mb-4 leading-relaxed">
          Áp dụng tối đa 3 loại voucher theo cơ chế Multi-slot: 1 Voucher Cửa hàng + 1 Voucher Toàn sàn + 1 Mã Miễn phí vận chuyển.
        </p>
        
        {/* Nhập mã voucher */}
        <div className="mb-6">
          <label htmlFor="voucher-code-input" className="font-bold text-taca-text-main mb-2 text-[12px] block uppercase tracking-wider">
            Nhập mã voucher
          </label>
          <div className="flex gap-2">
            <input 
              id="voucher-code-input"
              type="text" 
              value={inputCode}
              onChange={(e) => {
                setInputCode(e.target.value);
                setCodeMessage(null);
                setAmbiguousCandidates([]);
              }}
              placeholder="VD: APPLE300K, TACA200K, FREESHIP50K..." 
              className="flex-1 border border-taca-border rounded-lg px-3.5 py-2.5 text-[13px] uppercase font-bold focus:outline-none focus:border-taca-primary" 
            />
            <Button 
              type="button"
              variant="primary" 
              disabled={validatingCode || !inputCode.trim()}
              onClick={() => handleApplyInputCode()}
              className="h-10 px-5 text-[13px] font-bold rounded-lg shrink-0"
            >
              {validatingCode ? 'Đang kiểm...' : 'Áp dụng'}
            </Button>
          </div>
          {codeMessage && (
            <p className={`text-[12px] mt-1.5 flex items-center gap-1 font-medium ${
              codeMessage.type === 'error' ? 'text-taca-sale' : 'text-emerald-600'
            }`}>
              <AlertCircle size={13} />
              {codeMessage.text}
            </p>
          )}
          {ambiguousCandidates.length > 0 && (
            <div className="mt-2.5 p-2.5 rounded-lg border border-amber-200 bg-amber-50/60 space-y-1.5">
              <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wide m-0">
                Chọn cửa hàng áp dụng mã {inputCode.trim().toUpperCase()}:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {ambiguousCandidates.map((candidate, idx) => {
                  const candidateKey = candidate.voucher_id || candidate.shop_id || idx;
                  const label =
                    candidate.title ||
                    candidate.shop_name ||
                    (candidate.shop_id ? `Shop #${candidate.shop_id}` : candidate.scope || 'Voucher');
                  return (
                    <button
                      key={candidateKey}
                      type="button"
                      disabled={validatingCode}
                      onClick={() => handleApplyInputCode(candidate.shop_id || null)}
                      className="px-2.5 py-1.5 rounded-md border border-amber-300 bg-white hover:bg-amber-100/60 text-[12px] font-semibold text-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Danh sách Voucher - Duy nhất 1 thanh cuộn sạch sẽ */}
        {!loading && fetchError ? (
          <div className="mb-4">
            <AlertBanner
              variant="error"
              title="Không thể tải danh sách voucher"
              message={fetchError}
              action={(
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => loadActiveVouchers({ forceRefresh: true })}
                >
                  Thử lại
                </Button>
              )}
            />
          </div>
        ) : (
        <div className="space-y-6 max-h-[420px] overflow-y-auto pr-1">
          {/* 1. Voucher Cửa hàng (Slot SHOP) */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="font-bold text-taca-text-main text-[13px] uppercase tracking-wide flex items-center gap-1.5">
                <Ticket size={15} className="text-taca-sale" />
                VOUCHER CỬA HÀNG (TỐI ĐA 1 / SHOP)
              </h4>
              {tempShopVouchersList.length > 0 && (
                <button 
                  type="button"
                  onClick={() => setTempShopVouchersMap({})}
                  className="text-[11px] font-semibold text-taca-sale hover:underline cursor-pointer bg-transparent"
                >
                  Bỏ chọn voucher shop
                </button>
              )}
            </div>

            {loading ? (
              <p className="text-[12px] text-taca-text-muted py-2">Đang tải mã giảm giá...</p>
            ) : shopVouchers.length === 0 ? (
              <p className="text-[12px] text-taca-text-muted py-2">Không có voucher cửa hàng nào.</p>
            ) : (
              <div className="space-y-3">
                {shopVouchers.map(v => {
                  const slotKey = v.slotKey || `SHOP:${v.shop_id || 'DEFAULT'}`;
                  const activeForSlot = tempShopVouchersMap[slotKey];
                  const isChecked = activeForSlot?.id === v.id || activeForSlot?.code === v.code;
                  const { eligible: isEligible, reasonText } = evaluateEligibility(v, { subtotal, shopSubtotals });

                  return (
                    <button
                      type="button"
                      key={v.id}
                      disabled={!isEligible}
                      onClick={() => isEligible && handleToggleShopVoucher(v)}
                      className={`w-full text-left flex border rounded-xl overflow-hidden transition-all select-none ${
                        !isEligible 
                          ? 'opacity-50 bg-slate-50 border-slate-200 cursor-not-allowed'
                          : isChecked
                            ? 'border-taca-sale bg-rose-50/30 shadow-xs cursor-pointer'
                            : 'border-taca-border bg-white hover:border-slate-400 cursor-pointer'
                      }`}
                    >
                      <div className="w-24 sm:w-28 bg-[#FFF5F5] border-r border-dashed border-red-200 flex flex-col items-center justify-center p-2.5 sm:p-3 text-center shrink-0">
                        <span className="font-extrabold text-[15px] sm:text-[16px] text-taca-sale leading-tight">
                          {formatVoucherBadgeValue(v)}
                        </span>
                        <span className="text-[10px] font-bold text-taca-sale mt-0.5">Cửa hàng</span>
                      </div>
                      
                      <div className="flex-1 min-w-0 p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-taca-text-main text-[13px] break-words">{v.title}</p>
                          <p className="text-[11px] text-taca-text-muted mt-0.5 break-words">{v.subtitle || v.description}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-[11px] font-extrabold text-taca-sale bg-rose-100/60 px-1.5 py-0.5 rounded">
                              {v.code}
                            </span>
                            {isEligible ? (
                              <span className="text-[11px] text-emerald-600 font-medium inline-flex items-center gap-1">
                                <Check className="w-3 h-3" /> Đủ điều kiện
                              </span>
                            ) : (
                              <span className="text-[11px] text-taca-sale font-medium">{reasonText || 'Chưa đủ điều kiện'}</span>
                            )}
                          </div>
                        </div>

                        <div 
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isChecked 
                              ? 'border-taca-sale bg-taca-sale text-white' 
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check size={13} strokeWidth={3} />}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Voucher Taca Toàn sàn (Slot PLATFORM) */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="font-bold text-taca-text-main text-[13px] uppercase tracking-wide flex items-center gap-1.5">
                <Ticket size={15} className="text-taca-primary" />
                VOUCHER TACA TOÀN SÀN (TỐI ĐA 1)
              </h4>
              {tempTacaVoucher && (
                <button 
                  type="button"
                  onClick={() => setTempTacaVoucher(null)}
                  className="text-[11px] font-semibold text-taca-primary hover:underline cursor-pointer bg-transparent"
                >
                  Bỏ chọn voucher Taca
                </button>
              )}
            </div>

            {loading ? (
              <p className="text-[12px] text-taca-text-muted py-2">Đang tải mã giảm giá...</p>
            ) : tacaVouchers.length === 0 ? (
              <p className="text-[12px] text-taca-text-muted py-2">Không có voucher Taca nào.</p>
            ) : (
              <div className="space-y-3">
                {tacaVouchers.map(v => {
                  const isChecked = tempTacaVoucher?.id === v.id || tempTacaVoucher?.code === v.code;
                  const { eligible: isEligible, reasonText } = evaluateEligibility(v, { subtotal, shopSubtotals });

                  return (
                    <button
                      type="button"
                      key={v.id}
                      disabled={!isEligible}
                      onClick={() => isEligible && handleToggleTacaVoucher(v)}
                      className={`w-full text-left flex border rounded-xl overflow-hidden transition-all select-none ${
                        !isEligible 
                          ? 'opacity-50 bg-slate-50 border-slate-200 cursor-not-allowed'
                          : isChecked
                            ? 'border-taca-primary bg-indigo-50/40 shadow-xs cursor-pointer'
                            : 'border-taca-border bg-white hover:border-slate-400 cursor-pointer'
                      }`}
                    >
                      <div className="w-24 sm:w-28 bg-[#F5F3FF] border-r border-dashed border-indigo-200 flex flex-col items-center justify-center p-2.5 sm:p-3 text-center shrink-0">
                        <span className="font-extrabold text-[15px] sm:text-[16px] text-taca-primary leading-tight">
                          {formatVoucherBadgeValue(v)}
                        </span>
                        <span className="text-[10px] font-bold text-taca-primary mt-0.5">Toàn sàn</span>
                      </div>
                      
                      <div className="flex-1 min-w-0 p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-taca-text-main text-[13px] break-words">{v.title}</p>
                          <p className="text-[11px] text-taca-text-muted mt-0.5 break-words">{v.subtitle || v.description}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-[11px] font-extrabold text-taca-primary bg-indigo-100/70 px-1.5 py-0.5 rounded">
                              {v.code}
                            </span>
                            {isEligible ? (
                              <span className="text-[11px] text-emerald-600 font-medium inline-flex items-center gap-1">
                                <Check className="w-3 h-3" /> Đủ điều kiện
                              </span>
                            ) : (
                              <span className="text-[11px] text-taca-sale font-medium">{reasonText || 'Chưa đủ điều kiện'}</span>
                            )}
                          </div>
                        </div>

                        <div 
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isChecked 
                              ? 'border-taca-primary bg-taca-primary text-white' 
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check size={13} strokeWidth={3} />}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Mã Miễn phí vận chuyển (Slot FREESHIP) */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="font-bold text-taca-text-main text-[13px] uppercase tracking-wide flex items-center gap-1.5">
                <Truck size={15} className="text-emerald-600" />
                MÃ MIỄN PHÍ VẬN CHUYỂN (TỐI ĐA 1)
              </h4>
              {tempFreeshipVoucher && (
                <button 
                  type="button"
                  onClick={() => setTempFreeshipVoucher(null)}
                  className="text-[11px] font-semibold text-emerald-600 hover:underline cursor-pointer bg-transparent"
                >
                  Bỏ chọn mã freeship
                </button>
              )}
            </div>

            {loading ? (
              <p className="text-[12px] text-taca-text-muted py-2">Đang tải mã giảm giá...</p>
            ) : freeshipVouchers.length === 0 ? (
              degradedFreeshipFallback ? (
                <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/70 text-[12px] text-amber-800">
                  Danh sách mã miễn phí vận chuyển đang tạm gián đoạn từ máy chủ. Bạn vẫn có thể áp dụng mã cửa hàng và mã toàn sàn bên trên.
                </div>
              ) : (
                <p className="text-[12px] text-taca-text-muted py-2">Không có mã miễn phí vận chuyển nào.</p>
              )
            ) : (
              <div className="space-y-3">
                {freeshipVouchers.map(v => {
                  const isChecked = tempFreeshipVoucher?.id === v.id || tempFreeshipVoucher?.code === v.code;
                  const { eligible: isEligible, reasonText } = evaluateEligibility(v, { subtotal, shopSubtotals });

                  return (
                    <button
                      type="button"
                      key={v.id}
                      disabled={!isEligible}
                      onClick={() => isEligible && handleToggleFreeshipVoucher(v)}
                      className={`w-full text-left flex border rounded-xl overflow-hidden transition-all select-none ${
                        !isEligible 
                          ? 'opacity-50 bg-slate-50 border-slate-200 cursor-not-allowed'
                          : isChecked
                            ? 'border-emerald-500 bg-emerald-50/40 shadow-xs cursor-pointer'
                            : 'border-taca-border bg-white hover:border-slate-400 cursor-pointer'
                      }`}
                    >
                      <div className="w-24 sm:w-28 bg-[#ECFDF5] border-r border-dashed border-emerald-200 flex flex-col items-center justify-center p-2.5 sm:p-3 text-center shrink-0">
                        <span className="font-extrabold text-[15px] sm:text-[16px] text-emerald-600 leading-tight">
                          {formatVoucherBadgeValue(v)}
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 mt-0.5">Vận chuyển</span>
                      </div>
                      
                      <div className="flex-1 min-w-0 p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-taca-text-main text-[13px] break-words">{v.title}</p>
                          <p className="text-[11px] text-taca-text-muted mt-0.5 break-words">{v.subtitle || v.description}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded">
                              {v.code}
                            </span>
                            {isEligible ? (
                              <span className="text-[11px] text-emerald-600 font-medium inline-flex items-center gap-1">
                                <Check className="w-3 h-3" /> Đủ điều kiện
                              </span>
                            ) : (
                              <span className="text-[11px] text-taca-sale font-medium">{reasonText || 'Chưa đủ điều kiện'}</span>
                            )}
                          </div>
                        </div>

                        <div 
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isChecked 
                              ? 'border-emerald-600 bg-emerald-600 text-white' 
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check size={13} strokeWidth={3} />}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        )}

        {/* Thanh tóm tắt và nút Xác nhận áp dụng */}
        <div className="mt-6 pt-4 border-t border-taca-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-bold text-taca-text-main text-[13px]">
              {selectedCount > 0 ? `${selectedCount} voucher đã chọn` : 'Chưa chọn voucher nào'}
            </p>
            {totalSavings > 0 ? (
              <p className="font-extrabold text-emerald-600 text-[14px] mt-0.5">
                Tiết kiệm ước tính: {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(totalSavings)}
              </p>
            ) : (
              <p className="text-[12px] text-taca-text-muted mt-0.5">Mức giảm chính thức sẽ được máy chủ tạm tính</p>
            )}
          </div>
          
          <div className="flex flex-wrap items-center gap-2">
            {(tempShopVouchersList.length > 0 || tempTacaVoucher || tempFreeshipVoucher) && (
              <Button 
                variant="outline"
                onClick={() => {
                  setTempShopVouchersMap({});
                  setTempTacaVoucher(null);
                  setTempFreeshipVoucher(null);
                }}
                className="h-11 px-4 text-[13px] rounded-lg"
              >
                Bỏ chọn hết
              </Button>
            )}
            <Button 
              variant="primary"
              onClick={handleConfirm}
              className="h-11 px-6 text-[13px] font-bold rounded-lg"
            >
              Áp dụng voucher
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

ApplyVoucherModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  selectedShopVoucher: PropTypes.object,
  selectedShopVouchers: PropTypes.array,
  selectedTacaVoucher: PropTypes.object,
  selectedFreeshipVoucher: PropTypes.object,
  onApplyVouchers: PropTypes.func,
  subtotal: PropTypes.number,
  shippingFee: PropTypes.number,
  cartId: PropTypes.string,
  itemIds: PropTypes.array,
  shopSubtotals: PropTypes.object,
};
