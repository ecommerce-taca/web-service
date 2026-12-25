import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';

const NotificationBell = ({
  notifications = [],
  unreadCount = 0,
  loading = false,
  loadingMore = false,
  hasMore = false,
  error = '',
  onOpen,
  onMarkRead,
  onMarkAllRead,
  onSelectNotification,
  onRetry,
  onLoadMore,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next && onOpen) {
      onOpen();
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={handleToggle}
        aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
        aria-expanded={isOpen}
        className="relative p-2 rounded-full text-slate-600 hover:text-taca-primary hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-taca-primary/30"
      >
        <Bell className="w-5 h-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-taca-sale text-white text-[10px] font-bold flex items-center justify-center leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="region"
          aria-label="Danh sách thông báo"
          className="absolute right-0 mt-2 w-[320px] sm:w-[360px] max-w-[calc(100vw-24px)] bg-white border border-slate-200 rounded-2xl shadow-xl z-[120] overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-extrabold text-slate-900">Thông báo</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-blue-50 text-[#0A68FF] text-[10px] font-bold">
                  {unreadCount} mới
                </span>
              )}
            </div>
            {unreadCount > 0 && onMarkAllRead && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-[11px] font-semibold text-[#0A68FF] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đọc tất cả</span>
              </button>
            )}
          </div>

          <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
            {loading && notifications.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-slate-500">
                Đang tải thông báo...
              </div>
            ) : error ? (
              <div className="p-5 text-center space-y-2">
                <p className="text-[12px] text-rose-600 m-0">{error}</p>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Thử lại</span>
                  </button>
                )}
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-8 text-center text-[12px] text-slate-400">
                Chưa có thông báo mới.
              </div>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.notification_id}
                  type="button"
                  onClick={() => {
                    if (!item.read && onMarkRead) {
                      onMarkRead(item.notification_id);
                    }
                    if (onSelectNotification) {
                      onSelectNotification(item);
                      setIsOpen(false);
                    }
                  }}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    item.read ? 'bg-white hover:bg-slate-50' : 'bg-blue-50/40 hover:bg-blue-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`text-[12px] ${item.read ? 'font-semibold text-slate-700' : 'font-bold text-slate-900'}`}>
                      {item.title}
                    </span>
                    {!item.read && (
                      <span className="w-2 h-2 rounded-full bg-[#0A68FF] shrink-0 mt-1" aria-hidden="true" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 mb-0 line-clamp-2">
                    {item.body}
                  </p>
                  {item.created_at && (
                    <span className="block text-[10px] text-slate-400 mt-1">
                      {new Date(item.created_at).toLocaleString('vi-VN')}
                    </span>
                  )}
                </button>
              ))
            )}
            {hasMore && onLoadMore && notifications.length > 0 && (
              <div className="p-2.5 text-center bg-slate-50/50">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                  className="text-[11px] font-bold text-[#0A68FF] hover:underline disabled:opacity-50 cursor-pointer bg-transparent border-0"
                >
                  {loadingMore ? 'Đang tải thêm...' : 'Xem thêm thông báo'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

NotificationBell.propTypes = {
  notifications: PropTypes.arrayOf(
    PropTypes.shape({
      notification_id: PropTypes.string.isRequired,
      title: PropTypes.string,
      body: PropTypes.string,
      read: PropTypes.bool,
      created_at: PropTypes.string,
    })
  ),
  unreadCount: PropTypes.number,
  loading: PropTypes.bool,
  loadingMore: PropTypes.bool,
  hasMore: PropTypes.bool,
  error: PropTypes.string,
  onOpen: PropTypes.func,
  onMarkRead: PropTypes.func,
  onMarkAllRead: PropTypes.func,
  onSelectNotification: PropTypes.func,
  onRetry: PropTypes.func,
  onLoadMore: PropTypes.func,
  className: PropTypes.string,
};

export default NotificationBell;
