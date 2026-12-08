import PropTypes from 'prop-types';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

const VARIANT_CONFIG = {
  error: {
    container: 'bg-rose-50 border-rose-200 text-rose-900',
    iconColor: 'text-rose-600',
    dismissHover: 'hover:bg-rose-100 text-rose-600',
    Icon: AlertCircle,
    role: 'alert',
  },
  warning: {
    container: 'bg-amber-50 border-amber-200 text-amber-900',
    iconColor: 'text-amber-600',
    dismissHover: 'hover:bg-amber-100 text-amber-700',
    Icon: AlertTriangle,
    role: 'alert',
  },
  success: {
    container: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    iconColor: 'text-emerald-600',
    dismissHover: 'hover:bg-emerald-100 text-emerald-700',
    Icon: CheckCircle2,
    role: 'status',
  },
  info: {
    container: 'bg-blue-50 border-blue-200 text-blue-900',
    iconColor: 'text-blue-600',
    dismissHover: 'hover:bg-blue-100 text-blue-700',
    Icon: Info,
    role: 'status',
  },
};

const AlertBanner = ({
  variant = 'info',
  title = '',
  message = null,
  children = null,
  action = null,
  onDismiss = null,
  onClose = null,
  className = '',
}) => {
  const config = VARIANT_CONFIG[variant] || VARIANT_CONFIG.info;
  const Icon = config.Icon;
  const handleDismiss = onDismiss || onClose;
  const body = children ?? message;

  if (!title && !body) return null;

  return (
    <div
      role={config.role}
      className={`rounded-card border p-3.5 text-[13px] leading-relaxed ${config.container} ${className}`}
    >
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${config.iconColor}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {title && <p className="font-bold leading-snug">{title}</p>}
          {body && <div className={title ? 'mt-1' : ''}>{body}</div>}
          {action && <div className="mt-2.5 flex flex-wrap items-center gap-2">{action}</div>}
        </div>
        {handleDismiss && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Đóng cảnh báo"
            className={`shrink-0 rounded-control p-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary ${config.dismissHover}`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};

AlertBanner.propTypes = {
  variant: PropTypes.oneOf(['error', 'warning', 'success', 'info']),
  title: PropTypes.string,
  message: PropTypes.node,
  children: PropTypes.node,
  action: PropTypes.node,
  onDismiss: PropTypes.func,
  onClose: PropTypes.func,
  className: PropTypes.string,
};

export default AlertBanner;
