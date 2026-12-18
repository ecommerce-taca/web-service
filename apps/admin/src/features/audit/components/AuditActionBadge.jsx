import PropTypes from 'prop-types';
import { getActionBadgeMeta } from '../utils/auditLog.adapter';

export default function AuditActionBadge({ action, status }) {
  const { label, className } = getActionBadgeMeta(action, status);
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${className}`}>
      {label}
    </span>
  );
}

AuditActionBadge.propTypes = {
  action: PropTypes.string,
  status: PropTypes.string,
};
