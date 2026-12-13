import PropTypes from 'prop-types';
import { Compass, ArrowLeft } from 'lucide-react';
import Button from './Button';

const NotFoundPage = ({
  title = 'Không tìm thấy trang',
  description = 'Đường dẫn bạn truy cập không tồn tại hoặc đã bị thay đổi.',
  homeLabel = 'Về trang chủ',
  homeHref = '/',
  onGoHome,
}) => {
  const handleHome = () => {
    if (onGoHome) {
      onGoHome();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.href = homeHref;
    }
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white rounded-2xl border border-taca-border p-8 text-center shadow-sm space-y-4">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-taca-primary-light text-taca-primary flex items-center justify-center">
          <Compass className="w-7 h-7" aria-hidden="true" />
        </div>
        <div className="text-[40px] font-black text-taca-primary leading-none tracking-tight">
          404
        </div>
        <h1 className="text-[18px] font-extrabold text-taca-text-main m-0">
          {title}
        </h1>
        <p className="text-[13px] text-taca-text-muted leading-relaxed m-0">
          {description}
        </p>
        <div className="pt-2 flex justify-center">
          <Button type="button" variant="primary" onClick={handleHome}>
            <ArrowLeft className="w-4 h-4 mr-1.5" aria-hidden="true" />
            <span>{homeLabel}</span>
          </Button>
        </div>
      </div>
    </div>
  );
};

NotFoundPage.propTypes = {
  title: PropTypes.string,
  description: PropTypes.string,
  homeLabel: PropTypes.string,
  homeHref: PropTypes.string,
  onGoHome: PropTypes.func,
};

export default NotFoundPage;
