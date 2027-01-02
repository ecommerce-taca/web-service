import { useState, useEffect, useMemo } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import AdminSidebar from '../components/layout/AdminSidebar';
import AdminHeader from '../components/layout/AdminHeader';
import AdminLoginModal from '../components/common/AdminLoginModal';
import Admin2FASetupModal from '../components/common/Admin2FASetupModal';
import {
  getAdminUser,
  signoutAdmin,
  canAccessAdminPath,
  getDefaultAdminPath,
  getAdminSessionKey,
} from '../services/admin-auth.api';

export default function AdminLayout() {
  const [adminUser, setAdminUser] = useState(() => getAdminUser());
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [is2FASetupOpen, setIs2FASetupOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = location.pathname.startsWith('/admin') ? '/admin' : '';
  const hasRouteAccess = adminUser ? canAccessAdminPath(adminUser, location.pathname) : false;
  const adminUserKey = useMemo(() => getAdminSessionKey(adminUser), [adminUser]);

  const headerInfo = useMemo(() => {
    const path = location.pathname;
    if (path.includes('/forecast-models')) {
      return { title: 'Mô hình dự báo', subtitle: 'Theo dõi chất lượng và phiên bản mô hình dự báo tồn kho.' };
    }
    if (path.includes('/finance/dashboard')) {
      return {
        title: 'Dashboard Tài chính',
        subtitle:
          'Thống kê toàn diện GMV, doanh thu hoa hồng, thuế GTGT khấu trừ, vị thế ví người bán, quyết toán và đối soát VNPAY.',
      };
    }
    if (path.includes('/dashboard')) {
      return {
        title: 'Tổng quan hệ thống',
        subtitle: 'Theo dõi chỉ số vận hành toàn sàn, kiểm duyệt, tài chính và tình trạng đồng bộ tìm kiếm.',
      };
    }
    if (path.includes('/orders')) {
      return {
        title: 'Tra cứu đơn hàng',
        subtitle: 'Tra cứu chi tiết đơn hàng, thanh toán, mã giảm giá và lịch sử trạng thái toàn sàn.',
      };
    }
    if (path.includes('/shipments')) {
      return {
        title: 'Tra cứu vận đơn',
        subtitle: 'Theo dõi trạng thái giao hàng, mã vận đơn và tiến độ bàn giao của các đối tác vận chuyển.',
      };
    }
    if (path.includes('/reviews')) {
      return {
        title: 'Giám sát đánh giá',
        subtitle: 'Tra cứu và giám sát đánh giá sản phẩm từ người mua trên toàn sàn.',
      };
    }
    if (path.includes('/shops/kyc')) {
      return {
        title: 'Gian hàng & Thẩm định KYC',
        subtitle: 'Xét duyệt hồ sơ pháp lý người bán mới đăng ký để mở hoặc từ chối gian hàng.',
      };
    }
    if (path.includes('/shops')) {
      return {
        title: 'Gian hàng & Thẩm định KYC',
        subtitle: 'Theo dõi danh sách gian hàng, trạng thái hoạt động và tình trạng thẩm định KYC.',
      };
    }
    if (path.includes('/categories')) {
      return {
        title: 'Danh mục sàn',
        subtitle: 'Tổ chức cây danh mục tối đa 5 cấp và cấu hình thuế suất VAT theo ngành hàng.',
      };
    }
    if (path.includes('/products')) {
      return {
        title: 'Kiểm duyệt sản phẩm',
        subtitle: 'Giám sát sản phẩm đang bán, xử lý cảnh báo rủi ro và khóa/mở khóa vi phạm.',
      };
    }
    if (path.includes('/inventory')) {
      return {
        title: 'Đối soát tồn kho',
        subtitle: 'Kiểm tra sự khớp nhau giữa tồn kho hiện tại và tổng lịch sử nhập xuất của từng gian hàng.',
      };
    }
    if (path.includes('/fees')) {
      return {
        title: 'Phí sàn & Thuế GTGT',
        subtitle: 'Cấu hình mức phí hoa hồng theo ngành hàng và quy tắc khấu trừ thuế GTGT.',
      };
    }
    if (path.includes('/finance')) {
      return {
        title: 'Tài chính & Quyết toán',
        subtitle: 'Theo dõi doanh thu sàn, tạo đợt quyết toán trả shop và đối soát giao dịch VNPAY.',
      };
    }
    if (path.includes('/vouchers')) {
      return {
        title: 'Voucher toàn sàn',
        subtitle: 'Phát hành, chỉnh sửa và kiểm soát ngân sách mã giảm giá sàn & hỗ trợ phí ship.',
      };
    }
    if (path.includes('/search-index')) {
      return {
        title: 'Đồng bộ tìm kiếm',
        subtitle: 'Kiểm tra tình trạng hiển thị sản phẩm trên thanh tìm kiếm và khắc phục khi bị thiếu hoặc lệch giá.',
      };
    }
    if (path.includes('/notifications')) {
      return {
        title: 'Lịch sử gửi thông báo',
        subtitle: 'Theo dõi trạng thái gửi email và thông báo trong ứng dụng tới người mua và người bán.',
      };
    }
    if (path.includes('/users') || path.includes('/roles')) {
      return {
        title: 'Người dùng & Phân quyền',
        subtitle: 'Quản lý tài khoản, phân quyền vai trò vận hành và khóa/mở khóa tài khoản vi phạm.',
      };
    }
    if (path.includes('/audit-logs')) {
      return {
        title: 'Nhật ký kiểm toán',
        subtitle: 'Tra cứu lịch sử thao tác quản trị trên sản phẩm, danh mục và hồ sơ người bán.',
      };
    }
    if (path === '/admin' || path === '/admin/' || path === '/') {
      return {
        title: 'Tổng quan hệ thống',
        subtitle: 'Theo dõi chỉ số vận hành toàn sàn, kiểm duyệt, tài chính và tình trạng đồng bộ tìm kiếm.',
      };
    }
    return {
      title: 'Không tìm thấy trang',
      subtitle: 'Đường dẫn quản trị không tồn tại hoặc đã bị thay đổi.',
    };
  }, [location.pathname]);

  useEffect(() => {
    const handleAuthChange = () => {
      const current = getAdminUser();
      setAdminUser(current);
      if (!current) {
        setIsLoginModalOpen(true);
      }
    };

    const handleStorage = (evt) => {
      const key = evt?.key;
      if (!key || key === 'taca_access_token' || key === 'taca_user') {
        handleAuthChange();
      }
    };

    window.addEventListener('auth:login', handleAuthChange);
    window.addEventListener('auth:logout', handleAuthChange);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('auth:login', handleAuthChange);
      window.removeEventListener('auth:logout', handleAuthChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const handleSignOut = async () => {
    await signoutAdmin();
    setAdminUser(null);
    setIsLoginModalOpen(true);
  };

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-slate-900 font-sans relative">
      {/* Mobile/Tablet Off-canvas Drawer with Backdrop */}
      {isSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
            onClick={() => setIsSidebarOpen(false)}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 z-50 w-[260px] max-w-[85vw] h-full shadow-2xl flex flex-col">
            <AdminSidebar
              user={adminUser}
              onSignOut={handleSignOut}
              onOpen2FA={() => setIs2FASetupOpen(true)}
              onClose={() => setIsSidebarOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Desktop Sticky Sidebar (Part of flex flow, never overlaps content) */}
      <div className="hidden lg:flex w-[250px] shrink-0 flex-col h-screen sticky top-0 z-30 border-r border-slate-800 overflow-hidden">
        <AdminSidebar
          user={adminUser}
          onSignOut={handleSignOut}
          onOpen2FA={() => setIs2FASetupOpen(true)}
        />
      </div>

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <AdminHeader
          title={headerInfo.title}
          subtitle={headerInfo.subtitle}
          user={adminUser}
          onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {!adminUser ? (
            <div className="min-h-[50vh] flex flex-col items-center justify-center p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mb-4 shadow-xs">
                <ShieldAlert className="w-7 h-7" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Yêu cầu xác thực Quản trị viên</h2>
              <p className="text-xs text-slate-500 max-w-md mt-1 mb-5">
                Khu vực này yêu cầu tài khoản có thẩm quyền Quản trị và phiên làm việc hợp lệ.
              </p>
              <button
                type="button"
                onClick={() => setIsLoginModalOpen(true)}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-colors shadow-xs cursor-pointer"
              >
                Đăng nhập Quản trị
              </button>
            </div>
          ) : !hasRouteAccess ? (
            <div className="min-h-[50vh] flex flex-col items-center justify-center p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-4 shadow-xs">
                <ShieldAlert className="w-7 h-7" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Bạn không có quyền truy cập mục này</h2>
              <p className="text-xs text-slate-500 max-w-md mt-1 mb-5">
                Vai trò hiện tại của bạn chưa được cấp quyền thao tác trên phân hệ này. Vui lòng liên hệ Siêu quản trị nếu cần bổ sung quyền.
              </p>
              <button
                type="button"
                onClick={() => navigate(getDefaultAdminPath(adminUser, basePath), { replace: true })}
                className="px-5 py-2.5 bg-[#0A68FF] hover:bg-[#0855D2] text-white font-bold rounded-xl text-xs transition-colors shadow-xs cursor-pointer"
              >
                Về trang được cấp quyền
              </button>
            </div>
          ) : (
            <Outlet key={adminUserKey} />
          )}
        </main>
      </div>

      {/* Admin Login Modal Guard with 2FA TOTP support (#12) */}
      <AdminLoginModal
        isOpen={isLoginModalOpen || !adminUser}
        onClose={adminUser ? () => setIsLoginModalOpen(false) : undefined}
        onSuccess={() => {
          setAdminUser(getAdminUser());
          setIsLoginModalOpen(false);
        }}
      />

      {/* Admin 2FA Setup Modal (#11 & #12) */}
      <Admin2FASetupModal
        isOpen={is2FASetupOpen}
        onClose={() => setIs2FASetupOpen(false)}
        onEnrollSuccess={() => {
          setAdminUser(getAdminUser());
        }}
      />
    </div>
  );
}
