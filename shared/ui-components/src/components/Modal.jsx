import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X } from 'lucide-react';

let openModalCount = 0;

const Modal = ({
  isOpen,
  onClose,
  title,
  children,
  width = 'max-w-lg', // default width class
  hideCloseButton = false,
  hideHeader = false,
}) => {
  const modalRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement;
    openModalCount += 1;
    document.body.style.overflow = 'hidden';

    const getFocusable = () => {
      if (!modalRef.current) return [];
      return Array.from(
        modalRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
    };

    // Di chuyển focus vào bên trong modal khi mở
    const focusables = getFocusable();
    if (focusables.length > 0) {
      focusables[0].focus();
    } else {
      modalRef.current?.focus();
    }

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const items = getFocusable();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = '';
      }
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleBackdropMouseDown = (e) => {
    // Chỉ đóng modal nếu người dùng click trực tiếp vào vùng nền đen (backdrop)
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const modalElement = (
    <div
      className="fixed inset-0 z-[1000] m-0 flex items-center justify-center bg-black/50 backdrop-blur-sm transition-opacity"
      onMouseDown={handleBackdropMouseDown}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className={`relative m-4 flex max-h-[90vh] w-full ${width} flex-col rounded-panel border border-taca-border bg-white shadow-brand-lg focus:outline-none`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={!hideHeader ? titleId : undefined}
        aria-label={hideHeader ? title : undefined}
      >
        {!hideHeader && (
          <div className="flex items-center justify-between p-4 border-b border-taca-border">
            <h2 id={titleId} className="text-title font-bold text-taca-text-main">
              {title}
            </h2>
            {!hideCloseButton && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-control p-2 text-taca-text-muted transition-colors hover:bg-taca-surface hover:text-taca-text-main focus:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary cursor-pointer"
                aria-label="Đóng hộp thoại"
              >
                <X size={20} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {hideHeader && !hideCloseButton && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1 z-10 bg-white rounded-full shadow-sm text-taca-text-muted hover:text-taca-text-main transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary cursor-pointer"
            aria-label="Đóng hộp thoại"
          >
            <X size={20} aria-hidden="true" />
          </button>
        )}
        
        <div className="p-4 overflow-y-auto">
          {children}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalElement, document.body);
  }
  return modalElement;
};

Modal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  title: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
  width: PropTypes.string,
  hideCloseButton: PropTypes.bool,
  hideHeader: PropTypes.bool,
};

export default Modal;
