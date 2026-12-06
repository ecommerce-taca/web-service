import PropTypes from 'prop-types';
import { AlertTriangle, Info } from 'lucide-react';
import { Modal, Button } from '@taca/ui-components';

/**
 * Hộp thoại xác nhận hành động quan trọng thay thế window.confirm / window.alert trong Seller Portal.
 */
export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title = 'Xác nhận thao tác',
  description,
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  tone = 'warning',
  loading = false,
}) {
  const isDanger = tone === 'danger';
  const isInfo = tone === 'info';

  return (
    <Modal isOpen={isOpen} onClose={loading ? () => {} : onClose} title={title} width="max-w-md">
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
          <div className="min-w-0">{description}</div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          {cancelText && (
            <Button variant="secondary" size="sm" onClick={onClose} disabled={loading}>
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
}

ConfirmDialog.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
  title: PropTypes.string,
  description: PropTypes.node.isRequired,
  confirmText: PropTypes.string,
  cancelText: PropTypes.string,
  tone: PropTypes.oneOf(['warning', 'danger', 'info']),
  loading: PropTypes.bool,
};
