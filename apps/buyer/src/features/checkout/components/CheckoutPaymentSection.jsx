import { AlertTriangle } from 'lucide-react';
import { isMockMode } from '../../../../../../shared/utils/api-client';

export default function CheckoutPaymentSection({
  paymentMethod,
  setPaymentMethod,
  orderNote,
  setOrderNote,
  codDisabled = false,
  codDisabledReason = '',
}) {
  return (
            <div className="bg-white rounded-lg p-6 shadow-sm border border-taca-border">
              <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase mb-4">3. PHƯƠNG THỨC THANH TOÁN</h2>
              <div className="flex flex-wrap gap-4">
                {['COD', 'VNPAY QR'].map(method => {
                  const isDisabled = method === 'COD' && codDisabled;
                  const isSelected = paymentMethod === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        if (!isDisabled) setPaymentMethod(method);
                      }}
                      className={`px-5 py-2.5 border rounded-lg flex items-center transition-colors ${
                        isDisabled
                          ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-70'
                          : isSelected
                            ? 'border-taca-primary bg-indigo-50/50 text-taca-primary font-bold cursor-pointer'
                            : 'border-taca-border bg-white text-taca-text-muted hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <span className={`w-3.5 h-3.5 rounded-full mr-2.5 flex items-center justify-center border ${
                        isSelected ? 'border-taca-primary' : 'border-slate-300'
                      }`}>
                        {isSelected && <span className="w-2 h-2 bg-taca-primary rounded-full"></span>}
                      </span>
                      <span className="text-[13px] font-medium">
                        {method}{isDisabled ? ' (Không khả dụng)' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              {codDisabled && (
                <div className="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2 text-[12px] text-amber-800">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {codDisabledReason ||
                      'Một số gian hàng trong đơn hàng này không hỗ trợ thanh toán khi nhận hàng (COD). Hệ thống đã tự động chuyển sang VNPAY QR.'}
                  </span>
                </div>
              )}

              {isMockMode() && (
                <div className="mt-6">
                  <label htmlFor="order-notes" className="text-[12px] font-bold text-taca-text-main block mb-2">Lời nhắn cho người bán</label>
                  <textarea 
                    id="order-notes"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="Nhập ghi chú giao hàng hoặc dặn dò shop..."
                    className="w-full border border-taca-border bg-white rounded-lg p-3 text-[12px] font-medium text-taca-text-main focus:outline-none focus:ring-1 focus:ring-taca-primary focus:border-taca-primary resize-none"
                    rows="3"
                  ></textarea>
                </div>
              )}
            </div>
  );
}
