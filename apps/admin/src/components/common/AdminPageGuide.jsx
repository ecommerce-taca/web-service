import PropTypes from 'prop-types';
import { HelpCircle } from 'lucide-react';

/**
 * Thẻ tóm tắt mục đích và hướng dẫn đọc số liệu cho từng trang Admin.
 */
export default function AdminPageGuide({ title, description, items = [] }) {
  return (
    <section
      aria-label={title}
      className="bg-slate-50/90 border border-slate-200/90 rounded-2xl p-4 space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0A68FF] border border-blue-100 flex items-center justify-center shrink-0 mt-0.5">
          <HelpCircle className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-[13px] font-bold text-slate-900 leading-snug">{title}</h2>
          <p className="text-[12px] text-slate-600 mt-0.5 leading-relaxed">{description}</p>
        </div>
      </div>

      {items.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {items.map((item) => {
            const toneClass =
              item.tone === 'warning'
                ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                : item.tone === 'positive'
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                : 'bg-white border-slate-200 text-slate-800';
            return (
              <div
                key={item.label}
                className={`p-3 rounded-xl border text-[12px] leading-relaxed ${toneClass}`}
              >
                <div className="font-bold mb-0.5">{item.label}</div>
                <p className="text-[11.5px] opacity-90">{item.detail}</p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

AdminPageGuide.propTypes = {
  title: PropTypes.string.isRequired,
  description: PropTypes.string.isRequired,
  items: PropTypes.arrayOf(
    PropTypes.shape({
      label: PropTypes.string.isRequired,
      detail: PropTypes.string.isRequired,
      tone: PropTypes.oneOf(['default', 'positive', 'warning']),
    })
  ),
};
