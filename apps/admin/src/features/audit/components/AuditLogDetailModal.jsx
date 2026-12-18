import PropTypes from 'prop-types';
import { Clock, User, Target, FileText, Globe } from 'lucide-react';
import { Modal } from '@taca/ui-components';
import { formatTargetType } from '../utils/auditLog.adapter';
import AuditActionBadge from './AuditActionBadge';

export default function AuditLogDetailModal({ log, onClose }) {
  return (
    <Modal
      isOpen={Boolean(log)}
      onClose={onClose}
      title="Chi tiết bản ghi kiểm toán"
      width="max-w-xl"
    >
      {log && (
        <div className="space-y-4 text-[13px]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <AuditActionBadge action={log.action} status={log.status} />
            </div>
            <div className="flex items-center gap-1.5 text-[12px] text-slate-500 font-mono">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {log.created_at ? new Date(log.created_at).toLocaleString('vi-VN') : '—'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
              <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <User className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Người thực hiện</span>
              </div>
              <div className="font-bold text-slate-900 text-[14px]">{log.actor_name || '—'}</div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
              <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <Target className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đối tượng tác động</span>
              </div>
              <div className="font-bold text-slate-900 text-[14px]">{log.target_name || '—'}</div>
              <div className="text-[12px] text-slate-500">{formatTargetType(log.target_type)}</div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
            <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nội dung / Lý do chi tiết</span>
            </div>
            <p className="m-0 text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
              {log.details || 'Không có ghi chú chi tiết.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
            <span className="inline-flex items-center gap-1 font-mono">
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              IP: {log.ip_address || 'Không ghi nhận'}
            </span>
            <span className="font-mono">Mã sự kiện: {log.id}</span>
          </div>
        </div>
      )}
    </Modal>
  );
}

AuditLogDetailModal.propTypes = {
  log: PropTypes.object,
  onClose: PropTypes.func.isRequired,
};
