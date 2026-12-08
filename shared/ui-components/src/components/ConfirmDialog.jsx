import PropTypes from 'prop-types';
import { AlertTriangle, Info } from 'lucide-react';
import Modal from './Modal';
import Button from './Button';

/**
 * Standardized confirmation dialog supporting both unified props (`onClose`, `description`, `tone`)
 * and legacy Seller Portal props (`onCancel`, `message`, `confirmVariant`) for safe compatibility.
 */
const ConfirmDialog = ({
  isOpen,
  onClose = null,
  onCancel = null,
  onConfirm,
  title = 'Xác nhận thao tác',
  description = null,
  message = null,
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  tone = null,
  confirmVariant = null,
  loading = false,
}) => {
  const handleClose = onClose || onCancel || (() => {});
  const bodyContent = description ?? message ?? '';
  const resolvedTone =
    tone ||
    (confirmVariant === 'danger'
      ? 'danger'
      : confirmVariant === 'info'
      ? 'info'
      : 'warning');

  const isDanger = resolvedTone === 'danger';
  const isInfo = resolvedTone === 'info';

  return (
    <Modal isOpen={isOpen} onClose={loading ? () => {} : handleClose} title={title} width="max-w-md">
      <div className="space-y-4">
        <div
          className={`p-3.5 rounded-xl border flex items-start gap-3 text-[13px] leading-relaxed ${
            isDanger
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : isInfo
              ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {isInfo ? (
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${isDanger ? 'text-rose-600' : 'text-amber-600'}`}
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">{bodyContent}</div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          {cancelText && (
            <Button variant="secondary" size="sm" onClick={handleClose} disabled={loading}>
              {cancelText}
            </Button>
          )}
          <Button
            variant={isDanger ? 'danger' : 'primary'}
            size="sm"
            onClick={onConfirm}
            loading={loading}
          >
            {confirmText}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

ConfirmDialog.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func,
  onCancel: PropTypes.func,
  onConfirm: PropTypes.func.isRequired,
  title: PropTypes.string,
  description: PropTypes.node,
  message: PropTypes.node,
  confirmText: PropTypes.string,
  cancelText: PropTypes.string,
  tone: PropTypes.oneOf(['warning', 'danger', 'info']),
  confirmVariant: PropTypes.oneOf(['primary', 'danger', 'warning', 'info']),
  loading: PropTypes.bool,
};

export default ConfirmDialog;
