import { useEffect, useState } from 'react';
import {
  Smartphone,
  Laptop,
  Headphones,
  UtensilsCrossed,
  Gamepad2,
  Shirt,
  ShoppingBag,
  Sparkles,
  BookOpen,
  Dumbbell,
  Check,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/hooks/useAuth';
import {
  fetchOnboardingPreferences,
  saveOnboardingPreferences,
} from '../../../../../../shared/utils/recommendation-sdk';

const ONBOARDING_CATEGORIES = [
  { id: '01a2b6f9-6d91-72db-b86a-2a3b19e7e469', label: 'Điện thoại & Tablet', icon: Smartphone },
  { id: '01a2b6f9-d020-746e-900a-dbcb13d2021b', label: 'Laptop & Máy tính', icon: Laptop },
  { id: '01a2b6fa-04b3-741d-b2a3-803607e45444', label: 'Âm thanh & Loa', icon: Headphones },
  { id: '01a2b6fa-26bd-712f-bde6-3384789d1cf0', label: 'Điện gia dụng bếp', icon: UtensilsCrossed },
  { id: '01a2b6fa-391d-76eb-a13b-4dedc6a7e162', label: 'Phụ kiện & Gaming Gear', icon: Gamepad2 },
  { id: 'cat-fashion-men', label: 'Thời trang Nam', icon: Shirt },
  { id: 'cat-fashion-women', label: 'Thời trang Nữ', icon: ShoppingBag },
  { id: 'cat-beauty', label: 'Mỹ phẩm & Làm đẹp', icon: Sparkles },
  { id: 'cat-books', label: 'Sách & Văn phòng phẩm', icon: BookOpen },
  { id: 'cat-sports', label: 'Thể thao & Dã ngoại', icon: Dumbbell },
];

const MAX_SELECT = 5;

const InterestOnboardingModal = () => {
  const { user, isAuthenticated } = useAuth();
  const authKey = user?.id || user?.user_id || user?.email || '';
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !authKey) {
      setOpen(false);
      return undefined;
    }

    let active = true;
    const timer = setTimeout(async () => {
      const res = await fetchOnboardingPreferences();
      if (!active) return;
      if (res.ok && res.data?.should_prompt) {
        setSelected([]);
        setOpen(true);
      }
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isAuthenticated, authKey]);

  if (!open) return null;

  const toggleCategory = (catId) => {
    setSelected((prev) => {
      if (prev.includes(catId)) {
        return prev.filter((id) => id !== catId);
      }
      if (prev.length >= MAX_SELECT) {
        return prev;
      }
      return [...prev, catId];
    });
  };

  const handleSave = async () => {
    if (selected.length === 0 || saving) return;
    setSaving(true);
    await saveOnboardingPreferences({ categoryIds: selected, skipped: false });
    setSaving(false);
    setOpen(false);
    window.dispatchEvent(new CustomEvent('taca:preferences-updated'));
  };

  const handleSkip = async () => {
    if (saving) return;
    setSaving(true);
    await saveOnboardingPreferences({ categoryIds: [], skipped: true });
    setSaving(false);
    setOpen(false);
  };

  return (
    <div
      data-testid="interest-onboarding-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
    >
      <div className="relative w-full max-w-xl rounded-2xl border border-taca-border bg-white p-5 shadow-2xl sm:p-6">
        <button
          type="button"
          onClick={handleSkip}
          aria-label="Đóng"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="pr-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-taca-primary-light px-3 py-1 text-[11px] font-bold text-taca-primary">
            Chào mừng đến với Taca
          </span>
          <h3 id="onboarding-title" className="mt-2 text-[20px] font-black text-slate-900">
            Bạn đang quan tâm đến danh mục nào?
          </h3>
          <p className="mt-1 text-[13px] text-slate-500">
            Chọn nhanh 2–3 danh mục yêu thích (tối đa {MAX_SELECT}) để Taca sắp xếp sẵn những sản phẩm phù hợp nhất cho bạn.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-2">
          {ONBOARDING_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isSelected = selected.includes(cat.id);
            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`onboarding-cat-${cat.id}`}
                onClick={() => toggleCategory(cat.id)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? 'border-taca-primary bg-taca-primary-light text-taca-primary shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{cat.label}</span>
                </span>
                {isSelected && <Check className="h-4 w-4 shrink-0 text-taca-primary" />}
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex flex-col-reverse items-center justify-between gap-2.5 border-t border-slate-100 pt-4 sm:flex-row">
          <button
            type="button"
            data-testid="onboarding-skip-btn"
            onClick={handleSkip}
            disabled={saving}
            className="w-full rounded-xl px-4 py-2.5 text-[13px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 sm:w-auto cursor-pointer"
          >
            Bỏ qua lúc này
          </button>

          <button
            type="button"
            data-testid="onboarding-save-btn"
            onClick={handleSave}
            disabled={selected.length === 0 || saving}
            className="w-full rounded-xl bg-taca-primary px-5 py-2.5 text-[13px] font-bold text-white shadow-sm transition-all hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto cursor-pointer"
          >
            {saving
              ? 'Đang lưu...'
              : selected.length > 0
                ? `Lưu ${selected.length} danh mục & Khám phá`
                : 'Chọn ít nhất 1 danh mục'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default InterestOnboardingModal;
