import { isMockMode } from '../../../../../../shared/utils/api-client';

export default function CheckoutPaymentSection({ paymentMethod, setPaymentMethod, orderNote, setOrderNote }) {
  return (
            <div className="bg-white rounded-lg p-6 shadow-sm border border-taca-border">
              <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase mb-4">3. PHƯƠNG THỨC THANH TOÁN</h2>
              <div className="flex flex-wrap gap-4">
                {['COD', 'VNPAY QR'].map(method => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`px-5 py-2.5 border rounded-lg flex items-center transition-colors cursor-pointer ${
                      paymentMethod === method 
                        ? 'border-taca-primary bg-indigo-50/50 text-taca-primary font-bold' 
                        : 'border-taca-border bg-white text-taca-text-muted hover:bg-slate-50'
                    }`}
                  >
                    <span className={`w-3.5 h-3.5 rounded-full mr-2.5 flex items-center justify-center border ${
                      paymentMethod === method ? 'border-taca-primary' : 'border-slate-300'
                    }`}>
                      {paymentMethod === method && <span className="w-2 h-2 bg-taca-primary rounded-full"></span>}
                    </span>
                    <span className="text-[13px] font-medium">{method}</span>
                  </button>
                ))}
              </div>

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
