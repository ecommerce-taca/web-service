import { useCallback, useEffect, useId, useState } from 'react';
import PropTypes from 'prop-types';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { getGlobalToastStore, TOAST_TYPES } from './toastStore';

const VARIANT_STYLES = {
  [TOAST_TYPES.SUCCESS]: {
    container: 'bg-white border-emerald-200 text-slate-900',
    accent: 'bg-emerald-500',
    iconWrap: 'bg-emerald-50 text-emerald-600',
    Icon: CheckCircle2,
  },
  [TOAST_TYPES.ERROR]: {
    container: 'bg-white border-rose-200 text-slate-900',
    accent: 'bg-rose-500',
    iconWrap: 'bg-rose-50 text-rose-600',
    Icon: AlertCircle,
  },
  [TOAST_TYPES.WARNING]: {
    container: 'bg-white border-amber-200 text-slate-900',
    accent: 'bg-amber-500',
    iconWrap: 'bg-amber-50 text-amber-600',
    Icon: AlertTriangle,
  },
  [TOAST_TYPES.INFO]: {
    container: 'bg-white border-blue-200 text-slate-900',
    accent: 'bg-blue-500',
    iconWrap: 'bg-blue-50 text-blue-600',
    Icon: Info,
  },
};

const POSITION_CLASSES = {
  'top-right': 'top-4 right-4 items-end',
  'top-left': 'top-4 left-4 items-start',
  'bottom-right': 'bottom-4 right-4 items-end',
  'bottom-left': 'bottom-4 left-4 items-start',
};

/**
 * Shared ToastProvider that coordinates across standalone apps and Module Federation remotes.
 * Uses a global singleton store so only the single active owner provider renders the viewport,
 * preventing duplicate toasts or incompatible React contexts across federated bundles.
 */
const ToastProvider = ({ children, position = 'top-right' }) => {
  const providerId = useId();
  const store = getGlobalToastStore();
  const [snapshot, setSnapshot] = useState(() => store.getSnapshot());

  useEffect(() => {
    const unregister = store.registerProvider(providerId);
    const unsubscribe = store.subscribe(() => {
      setSnapshot(store.getSnapshot());
    });
    setSnapshot(store.getSnapshot());

    return () => {
      unsubscribe();
      unregister();
    };
  }, [providerId, store]);

  const handleDismiss = useCallback(
    (id) => {
      store.dismiss(id);
    },
    [store]
  );

  const isOwner = snapshot.ownerId === providerId;
  const positionClass = POSITION_CLASSES[position] || POSITION_CLASSES['top-right'];

  return (
    <>
      {children}
      {isOwner && (
        <div
          role="region"
          aria-label="Thông báo hệ thống"
          aria-live="polite"
          className={`fixed z-[120] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0 ${positionClass}`}
        >
          {snapshot.toasts.map((item) => {
            const style = VARIANT_STYLES[item.type] || VARIANT_STYLES[TOAST_TYPES.INFO];
            const Icon = style.Icon;
            const isError = item.type === TOAST_TYPES.ERROR;

            return (
              <div
                key={item.id}
                role={isError ? 'alert' : 'status'}
                aria-live={isError ? 'assertive' : 'polite'}
                className={`pointer-events-auto relative w-full overflow-hidden rounded-card border shadow-brand-lg transition-all ${style.container}`}
              >
                <div className={`absolute left-0 top-0 bottom-0 w-1 ${style.accent}`} aria-hidden="true" />
                <div className="flex items-start gap-3 p-3.5 pl-4">
                  <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${style.iconWrap}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {item.title && (
                      <p className="text-[13px] font-bold text-slate-900 leading-snug">
                        {item.title}
                      </p>
                    )}
                    {item.message && (
                      <p className={`text-[13px] text-slate-700 leading-relaxed ${item.title ? 'mt-0.5' : ''}`}>
                        {item.message}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDismiss(item.id)}
                    aria-label="Đóng thông báo"
                    className="shrink-0 rounded-control p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};

ToastProvider.propTypes = {
  children: PropTypes.node.isRequired,
  position: PropTypes.oneOf(['top-right', 'top-left', 'bottom-right', 'bottom-left']),
};

export default ToastProvider;
