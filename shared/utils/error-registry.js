/**
 * Centralized Business Error Registry for Taca Ecommerce frontend.
 *
 * Only maps error codes verified from API contracts and existing domain modules.
 * Unknown or unverified codes must fall back safely in `error-normalizer.js`.
 */

const createEntry = (message, meta = {}) =>
  Object.freeze({
    message,
    ...meta,
  });

export const BUSINESS_ERROR_REGISTRY = Object.freeze({
  // GATEWAY (docs/api/error-handling.md)
  GATEWAY_INVALID_REQUEST: createEntry('Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại thông tin.', {
    category: 'validation',
    retryable: false,
  }),
  GATEWAY_AUTH_REQUIRED: createEntry('Vui lòng đăng nhập để tiếp tục.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  GATEWAY_TOKEN_INVALID: createEntry('Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  GATEWAY_TOKEN_EXPIRED: createEntry('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  GATEWAY_PERMISSION_DENIED: createEntry('Bạn không có quyền thực hiện thao tác này.', {
    category: 'permission',
    retryable: false,
  }),
  GATEWAY_RATE_LIMITED: createEntry('Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.', {
    category: 'rate_limit',
    retryable: true,
  }),
  GATEWAY_UPSTREAM_TIMEOUT: createEntry('Hệ thống phản hồi chậm. Vui lòng thử lại.', {
    category: 'timeout',
    retryable: true,
  }),
  GATEWAY_UPSTREAM_UNAVAILABLE: createEntry('Hệ thống đang bảo trì hoặc tạm gián đoạn. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // AUTH (docs/api/error-handling.md & apps/buyer/src/features/auth/utils/authError.js)
  AUTH_INVALID_CREDENTIALS: createEntry('Email/Số điện thoại hoặc mật khẩu không chính xác.', {
    category: 'authentication',
    retryable: false,
  }),
  AUTH_EMAIL_ALREADY_EXISTS: createEntry('Địa chỉ email này đã được sử dụng.', {
    category: 'conflict',
    retryable: false,
  }),
  AUTH_EMAIL_EXISTS: createEntry('Tài khoản hoặc email này đã tồn tại trong hệ thống. Vui lòng đăng nhập.', {
    category: 'conflict',
    retryable: false,
  }),
  AUTH_PHONE_ALREADY_EXISTS: createEntry('Số điện thoại đã được liên kết với tài khoản khác.', {
    category: 'conflict',
    retryable: false,
  }),
  AUTH_PHONE_EXISTS: createEntry('Số điện thoại này đã được sử dụng cho một tài khoản khác.', {
    category: 'conflict',
    retryable: false,
  }),
  AUTH_OTP_INVALID: createEntry('Mã OTP không chính xác.', {
    category: 'validation',
    retryable: false,
  }),
  AUTH_OTP_EXPIRED: createEntry('Mã OTP đã hết hạn hiệu lực. Vui lòng yêu cầu mã mới.', {
    category: 'validation',
    retryable: false,
  }),
  AUTH_ACCOUNT_LOCKED: createEntry('Tài khoản đã bị tạm khóa. Vui lòng thử lại sau hoặc liên hệ bộ phận hỗ trợ.', {
    category: 'permission',
    retryable: false,
  }),
  AUTH_ACCOUNT_SUSPENDED: createEntry('Tài khoản của bạn đã bị tạm khóa. Vui lòng liên hệ bộ phận hỗ trợ.', {
    category: 'permission',
    retryable: false,
  }),
  AUTH_EMAIL_NOT_VERIFIED: createEntry('Email chưa được xác thực. Vui lòng kiểm tra hộp thư để xác nhận tài khoản.', {
    category: 'permission',
    retryable: false,
  }),
  AUTH_PHONE_NOT_VERIFIED: createEntry('Số điện thoại chưa được xác thực.', {
    category: 'permission',
    retryable: false,
  }),
  AUTH_VERIFICATION_INVALID: createEntry('Đường dẫn xác thực không hợp lệ, đã hết hạn hoặc đã được sử dụng.', {
    category: 'validation',
    retryable: false,
  }),
  AUTH_VERIFICATION_ALREADY_COMPLETE: createEntry(
    'Tài khoản này đã được xác thực trước đó. Bạn có thể đăng nhập ngay.',
    {
      category: 'conflict',
      retryable: false,
      contexts: {
        resend: 'Email của tài khoản này đã được xác thực trước đó.',
        profile: 'Email của tài khoản này đã được xác thực trước đó.',
      },
    }
  ),
  AUTH_RESEND_LIMIT_EXCEEDED: createEntry(
    'Bạn đã yêu cầu gửi lại email xác thực quá số lần cho phép. Vui lòng thử lại sau.',
    {
      category: 'rate_limit',
      retryable: true,
    }
  ),
  AUTH_INVALID_INPUT: createEntry('Thông tin nhập vào không hợp lệ. Vui lòng kiểm tra lại.', {
    category: 'validation',
    retryable: false,
    contexts: {
      signup: 'Thông tin đăng ký không hợp lệ. Vui lòng kiểm tra lại họ tên, email hoặc mật khẩu.',
    },
  }),
  AUTH_USER_NOT_FOUND: createEntry('Không tìm thấy tài khoản trên hệ thống.', {
    category: 'business',
    retryable: false,
    contexts: {
      signin: 'Tài khoản không tồn tại trên hệ thống. Vui lòng kiểm tra lại hoặc đăng ký mới.',
      verify: 'Đường dẫn xác thực không hợp lệ hoặc không tìm thấy tài khoản.',
    },
  }),
  AUTH_REFRESH_TOKEN_INVALID: createEntry('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  AUTH_SESSION_EXPIRED: createEntry(
    'Phiên xác minh tạm đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.',
    {
      category: 'authentication',
      requiresAuth: true,
      retryable: false,
    }
  ),
  AUTH_UNAUTHORIZED: createEntry('Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  AUTH_MFA_REQUIRED: createEntry('Thao tác này yêu cầu xác thực 2 lớp (2FA). Vui lòng nhập mã OTP để tiếp tục.', {
    category: 'authentication',
    requiresMfa: true,
    retryable: false,
  }),
  RBAC_MFA_REQUIRED: createEntry('Thao tác quản trị nhạy cảm yêu cầu xác thực 2 lớp (Step-Up 2FA).', {
    category: 'authentication',
    requiresMfa: true,
    retryable: false,
  }),
  AUTH_MFA_ALREADY_ENABLED: createEntry('Tài khoản đã được bật xác thực 2 lớp (2FA) trước đó.', {
    category: 'conflict',
    retryable: false,
  }),
  AUTH_MFA_INVALID: createEntry('Mã xác thực 2FA hoặc mã khôi phục không chính xác.', {
    category: 'validation',
    retryable: false,
  }),
  AUTH_MFA_CHALLENGE_EXPIRED: createEntry('Phiên xác thực 2FA đã hết hạn. Vui lòng thử lại.', {
    category: 'validation',
    retryable: true,
  }),
  AUTH_MFA_ATTEMPTS_EXCEEDED: createEntry('Bạn đã nhập sai mã 2FA quá nhiều lần. Vui lòng thử lại sau ít phút.', {
    category: 'rate_limit',
    retryable: true,
  }),
  AUTH_CURRENT_PASSWORD_INVALID: createEntry('Mật khẩu hiện tại không chính xác.', {
    category: 'validation',
    requiresAuth: false,
    retryable: false,
  }),
  AUTH_PASSWORD_REUSE: createEntry('Mật khẩu mới không được trùng với mật khẩu gần đây. Vui lòng chọn mật khẩu khác.', {
    category: 'validation',
    retryable: false,
  }),
  AUTH_RESET_INVALID: createEntry('Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.', {
    category: 'validation',
    retryable: false,
  }),
  AUTH_REFRESH_REUSED: createEntry('Phiên đăng nhập bị thu hồi vì phát hiện bất thường. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  AUTH_TOKEN_INVALID: createEntry('Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  AUTH_TOKEN_EXPIRED: createEntry('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  AUTH_OTP_RATE_LIMITED: createEntry('Bạn đã yêu cầu gửi mã OTP quá nhanh. Vui lòng chờ giây lát rồi thử lại.', {
    category: 'rate_limit',
    retryable: true,
  }),
  AUTH_OTP_ATTEMPTS_EXCEEDED: createEntry('Bạn đã nhập sai mã OTP quá số lần cho phép. Vui lòng yêu cầu mã mới.', {
    category: 'rate_limit',
    retryable: true,
  }),
  AUTH_GOOGLE_TOKEN_INVALID: createEntry('Mã xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng thử đăng nhập lại.', {
    category: 'authentication',
    retryable: true,
  }),
  AUTH_GOOGLE_UNAVAILABLE: createEntry('Dịch vụ đăng nhập Google tạm thời gián đoạn. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  AUTH_GOOGLE_LINK_REQUIRED: createEntry(
    'Email này đã đăng ký bằng mật khẩu. Vui lòng đăng nhập bằng mật khẩu rồi liên kết tài khoản Google trong mục Hồ sơ.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  AUTH_GOOGLE_IDENTITY_LINKED: createEntry('Tài khoản Google này đã được liên kết với một tài khoản khác.', {
    category: 'conflict',
    retryable: false,
  }),
  AUTH_TAX_CODE_EXISTS: createEntry('Mã số thuế này đã được đăng ký cho một gian hàng khác.', {
    category: 'conflict',
    retryable: false,
  }),
  PROFILE_INVALID: createEntry('Thông tin hồ sơ không hợp lệ. Vui lòng kiểm tra lại các trường đã nhập.', {
    category: 'validation',
    retryable: false,
  }),
  ADDRESS_LIMIT_REACHED: createEntry('Bạn đã đạt giới hạn tối đa 20 địa chỉ nhận hàng. Vui lòng xóa bớt địa chỉ cũ.', {
    category: 'business',
    retryable: false,
  }),
  FAVORITE_LIMIT_REACHED: createEntry('Bạn đã đạt giới hạn tối đa số sản phẩm yêu thích. Vui lòng bỏ bớt sản phẩm cũ.', {
    category: 'conflict',
    retryable: false,
  }),
  SHOP_FOLLOW_LIMIT_REACHED: createEntry('Bạn đã đạt giới hạn tối đa số gian hàng đang theo dõi. Vui lòng bỏ theo dõi bớt gian hàng cũ.', {
    category: 'conflict',
    retryable: false,
  }),
  ADDRESS_NOT_FOUND: createEntry('Không tìm thấy địa chỉ nhận hàng yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  ADDRESS_DEFAULT_REQUIRED: createEntry(
    'Tài khoản cần giữ ít nhất một địa chỉ nhận hàng mặc định. Hãy chọn địa chỉ khác làm mặc định trước khi thay đổi hoặc xóa.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  ADDRESS_LOCATION_INVALID: createEntry('Thông tin Tỉnh/Thành phố hoặc Phường/Xã không hợp lệ. Vui lòng chọn lại.', {
    category: 'validation',
    retryable: false,
  }),
  LOCATION_PROVINCE_NOT_FOUND: createEntry('Không tìm thấy Tỉnh/Thành phố tương ứng trong danh mục hành chính.', {
    category: 'business',
    retryable: false,
  }),
  RBAC_PERMISSION_DENIED: createEntry('Tài khoản của bạn không có đủ quyền để thực hiện thao tác này.', {
    category: 'permission',
    retryable: false,
  }),
  RBAC_INVALID_ROLE: createEntry('Vai trò được chọn không hợp lệ hoặc không thể gán trực tiếp ở màn hình này.', {
    category: 'validation',
    retryable: false,
  }),
  RBAC_ASSIGNMENT_EXISTS: createEntry('Người dùng đã được cấp vai trò này trước đó.', {
    category: 'conflict',
    retryable: false,
  }),
  RBAC_ASSIGNMENT_NOT_FOUND: createEntry('Người dùng không sở hữu vai trò này để thu hồi.', {
    category: 'conflict',
    retryable: false,
  }),

  // CART (apps/buyer/src/features/cart/services/cart.api.js)
  CART_INVALID_INPUT: createEntry('Dữ liệu giỏ hàng không hợp lệ (số lượng từ 1 đến 999).', {
    category: 'validation',
    retryable: false,
  }),
  CART_UNAUTHENTICATED: createEntry('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  CART_FORBIDDEN: createEntry('Bạn không có quyền thực hiện thao tác này trên giỏ hàng.', {
    category: 'permission',
    retryable: false,
  }),
  CART_ITEM_NOT_FOUND: createEntry('Sản phẩm không còn tồn tại trong giỏ hàng.', {
    category: 'business',
    retryable: false,
  }),
  CART_PRODUCT_UNAVAILABLE: createEntry('Sản phẩm hoặc phân loại này hiện không khả dụng.', {
    category: 'business',
    retryable: false,
  }),
  CART_TOO_MANY_ITEMS: createEntry('Giỏ hàng đã đạt giới hạn tối đa 100 sản phẩm.', {
    category: 'business',
    retryable: false,
  }),
  CART_VERSION_CONFLICT: createEntry('Giỏ hàng vừa được cập nhật ở nơi khác. Vui lòng tải lại dữ liệu mới nhất.', {
    category: 'conflict',
    retryable: true,
  }),
  CART_IDEMPOTENCY_CONFLICT: createEntry('Thao tác bị xung đột yêu cầu. Vui lòng thử lại.', {
    category: 'conflict',
    retryable: true,
  }),
  CART_DEPENDENCY_UNAVAILABLE: createEntry('Hệ thống kiểm tra sản phẩm/tồn kho tạm thời gián đoạn. Vui lòng thử lại.', {
    category: 'server',
    retryable: true,
  }),
  CART_STORAGE_UNAVAILABLE: createEntry('Dịch vụ giỏ hàng tạm thời quá tải. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  CART_INTERNAL_ERROR: createEntry('Lỗi hệ thống giỏ hàng. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // ORDER & CHECKOUT (docs/api/error-handling.md, docs/checkout-docs/docs/api/checkout.md, docs/checkout-docs/docs/lld/checkout.md §7)
  PRICE_CHANGED: createEntry(
    'Đơn giá sản phẩm trong giỏ hàng đã thay đổi. Vui lòng kiểm tra lại trước khi đặt hàng.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  STOCK_LOW: createEntry(
    'Một số sản phẩm trong đơn chỉ còn ít hàng trong kho. Vui lòng kiểm tra số lượng trước khi đặt hàng.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  ITEM_UNAVAILABLE: createEntry(
    'Một hoặc nhiều sản phẩm trong giỏ hiện không còn khả dụng và sẽ bị loại khỏi đơn đặt hàng.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  VOUCHER_NOT_APPLICABLE: createEntry(
    'Mã giảm giá hiện không áp dụng được cho đơn hàng này. Vui lòng kiểm tra điều kiện áp dụng.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  ORDER_STOCK_UNAVAILABLE: createEntry('Sản phẩm hoặc biến thể SKU hiện không đủ số lượng tồn kho.', {
    category: 'business',
    retryable: false,
  }),
  CHECKOUT_INVALID_INPUT: createEntry(
    'Thông tin đặt hàng không hợp lệ. Vui lòng kiểm tra lại các trường dữ liệu.',
    {
      category: 'validation',
      retryable: false,
    }
  ),
  CHECKOUT_UNAUTHENTICATED: createEntry('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  CHECKOUT_FORBIDDEN: createEntry('Bạn không có quyền thực hiện thao tác đặt hàng với dữ liệu này.', {
    category: 'permission',
    retryable: false,
  }),
  CHECKOUT_CART_EMPTY: createEntry('Không có sản phẩm hợp lệ được chọn trong giỏ hàng để đặt hàng.', {
    category: 'business',
    retryable: false,
  }),
  CHECKOUT_PRODUCT_UNAVAILABLE: createEntry(
    'Một hoặc nhiều sản phẩm hoặc phân loại trong đơn hiện không còn khả dụng để bán.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  CHECKOUT_PRICE_CHANGED: createEntry(
    'Đơn giá sản phẩm vừa thay đổi so với bảng tạm tính. Vui lòng kiểm tra lại giá mới trước khi đặt hàng.',
    {
      category: 'conflict',
      retryable: true,
    }
  ),
  CHECKOUT_STOCK_UNAVAILABLE: createEntry(
    'Một hoặc nhiều sản phẩm trong đơn không còn đủ tồn kho khả dụng. Vui lòng kiểm tra lại giỏ hàng.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  CHECKOUT_RESERVATION_EXPIRED: createEntry(
    'Thời gian giữ hàng đã hết hạn. Vui lòng kiểm tra lại giỏ hàng và thử đặt lại.',
    {
      category: 'conflict',
      retryable: true,
    }
  ),
  CHECKOUT_QUOTE_EXPIRED: createEntry(
    'Báo giá vận chuyển đã hết hạn. Hệ thống sẽ cập nhật lại báo giá mới để bạn xác nhận.',
    {
      category: 'conflict',
      retryable: true,
    }
  ),
  CHECKOUT_VOUCHER_INVALID: createEntry(
    'Mã voucher áp dụng không hợp lệ, chưa tới thời gian áp dụng hoặc đã hết hạn sử dụng.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  CHECKOUT_VOUCHER_SLOT_CONFLICT: createEntry(
    'Xung đột loại voucher: mỗi đơn hàng chỉ được dùng tối đa 1 voucher sàn, 1 mã freeship và 1 voucher shop cho mỗi gian hàng.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  CHECKOUT_VOUCHER_LIMIT_REACHED: createEntry('Mã giảm giá đã hết lượt sử dụng.', {
    category: 'conflict',
    retryable: false,
  }),
  CHECKOUT_ADDRESS_INVALID: createEntry(
    'Địa chỉ giao hàng không hợp lệ. Vui lòng kiểm tra hoặc chọn địa chỉ khác.',
    {
      category: 'validation',
      retryable: false,
    }
  ),
  CHECKOUT_IN_PROGRESS: createEntry(
    'Yêu cầu đặt hàng trước đang được xử lý. Vui lòng đợi giây lát rồi thử lại.',
    {
      category: 'conflict',
      retryable: true,
    }
  ),
  CHECKOUT_IDEMPOTENCY_CONFLICT: createEntry(
    'Yêu cầu đặt hàng bị xung đột thông tin với giao dịch trước đó. Vui lòng tải lại trang và thử lại.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  CHECKOUT_DEPENDENCY_UNAVAILABLE: createEntry(
    'Hệ thống xử lý đặt hàng tạm thời gián đoạn. Vui lòng thử lại sau ít phút.',
    {
      category: 'server',
      retryable: true,
    }
  ),
  CHECKOUT_INTERNAL_ERROR: createEntry(
    'Lỗi hệ thống trong quá trình xử lý đặt hàng. Vui lòng thử lại sau.',
    {
      category: 'server',
      retryable: true,
    }
  ),
  CHECKOUT_COD_UNAVAILABLE: createEntry(
    'Một số gian hàng trong đơn hàng này không hỗ trợ thanh toán khi nhận hàng (COD). Vui lòng chọn VNPAY.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  CHECKOUT_SHOP_WAREHOUSE_MISSING: createEntry(
    'Gian hàng chưa cấu hình địa chỉ kho lấy hàng. Vui lòng liên hệ cửa hàng hoặc thử lại sau.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  CHECKOUT_PARCEL_DATA_MISSING: createEntry(
    'Sản phẩm chưa có thông tin khối lượng hoặc kích thước đóng gói để tính phí vận chuyển. Vui lòng liên hệ cửa hàng hoặc bỏ chọn sản phẩm này.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  PARCEL_DATA_MISSING: createEntry(
    'Sản phẩm chưa được khai báo khối lượng hoặc kích thước đóng gói ước tính để tính phí vận chuyển.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  CHECKOUT_CARRIER_NOT_CONFIGURED: createEntry(
    'Đơn vị vận chuyển chưa được cấu hình. Vui lòng thử lại sau.',
    {
      category: 'server',
      retryable: false,
    }
  ),
  CHECKOUT_CARRIER_UNAVAILABLE: createEntry(
    'Đơn vị vận chuyển hiện tạm ngưng hoạt động. Vui lòng thử lại sau ít phút.',
    {
      category: 'server',
      retryable: true,
    }
  ),
  CHECKOUT_GROUP_NOT_FOUND: createEntry(
    'Không tìm thấy phiên thanh toán này. Vui lòng kiểm tra lại trong mục Đơn hàng của tôi.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  CHECKOUT_VOUCHER_CODE_EXISTS: createEntry(
    'Mã giảm giá này đã tồn tại. Vui lòng chọn mã khác.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  CHECKOUT_VOUCHER_CODE_LOCKED: createEntry(
    'Mã giảm giá đã có lượt sử dụng nên không thể đổi mã (code).',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  CHECKOUT_FAILED: createEntry(
    'Đặt hàng không thành công. Vui lòng kiểm tra lại giỏ hàng và thử lại.',
    {
      category: 'business',
      retryable: true,
    }
  ),
  ORDER_PRICE_CHANGED: createEntry('Đơn giá sản phẩm đã thay đổi trong lúc đặt hàng. Vui lòng kiểm tra và xác nhận lại.', {
    category: 'conflict',
    retryable: false,
  }),
  ORDER_VOUCHER_EXPIRED: createEntry('Mã giảm giá đã hết hạn sử dụng.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_VOUCHER_MIN_SPEND_NOT_MET: createEntry('Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã giảm giá.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_VOUCHER_INVALID: createEntry('Mã giảm giá không hợp lệ hoặc đã hết hạn sử dụng.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_VOUCHER_SLOT_CONFLICT: createEntry(
    'Xung đột loại mã giảm giá: mỗi đơn hàng chỉ áp dụng tối đa 1 voucher sàn, 1 voucher shop và 1 mã freeship.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  ORDER_VOUCHER_CODE_EXISTS: createEntry('Mã voucher này đã tồn tại trong hệ thống.', {
    category: 'conflict',
    retryable: false,
  }),
  ORDER_VOUCHER_NOT_FOUND: createEntry('Không tìm thấy mã voucher yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_CANNOT_CANCEL: createEntry('Đơn hàng đã bàn giao cho đơn vị vận chuyển, không thể hủy trực tiếp.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_INVALID_INPUT: createEntry('Dữ liệu yêu cầu đơn hàng không hợp lệ. Vui lòng kiểm tra lại.', {
    category: 'validation',
    retryable: false,
  }),
  ORDER_UNAUTHENTICATED: createEntry('Vui lòng đăng nhập để thực hiện thao tác với đơn hàng.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  ORDER_FORBIDDEN: createEntry('Bạn không có quyền xem hoặc thao tác trên đơn hàng này.', {
    category: 'permission',
    retryable: false,
  }),
  ORDER_NOT_FOUND: createEntry('Không tìm thấy đơn hàng yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_VERSION_CONFLICT: createEntry('Trạng thái đơn hàng vừa được cập nhật. Vui lòng tải lại dữ liệu mới nhất.', {
    category: 'conflict',
    retryable: true,
  }),
  ORDER_IDEMPOTENCY_CONFLICT: createEntry('Yêu cầu bị xung đột khóa giao dịch trước đó. Vui lòng tải lại đơn hàng.', {
    category: 'conflict',
    retryable: false,
  }),
  ORDER_CANCEL_NOT_ALLOWED: createEntry('Trạng thái hiện tại của đơn hàng không cho phép hủy.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_DELIVERY_NOT_READY: createEntry(
    'Hãng vận chuyển chưa xác nhận giao hàng thành công cho đơn này.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  ORDER_STATE_INVALID: createEntry('Trạng thái hiện tại của đơn hàng không hợp lệ cho thao tác này.', {
    category: 'business',
    retryable: false,
  }),
  ORDER_INVOICE_NOT_READY: createEntry(
    'Hóa đơn điện tử chưa được phát hành. Vui lòng thử lại sau khi đơn được xác nhận và thanh toán.',
    {
      category: 'business',
      retryable: true,
    }
  ),
  ORDER_EXPORT_TOO_LARGE: createEntry(
    'Số lượng đơn hàng xuất vượt quá giới hạn 10.000 đơn. Vui lòng thu hẹp khoảng thời gian hoặc lọc theo trạng thái.',
    {
      category: 'validation',
      retryable: false,
    }
  ),
  ORDER_DEPENDENCY_UNAVAILABLE: createEntry(
    'Dịch vụ liên quan (vận chuyển hoặc lưu trữ) tạm thời gián đoạn. Vui lòng thử lại sau.',
    {
      category: 'server',
      retryable: true,
    }
  ),
  ORDER_INTERNAL_ERROR: createEntry('Hệ thống xử lý đơn hàng đang gặp sự cố. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // PAYMENT & WALLET (ecommerce-taca/payment-wallet-service@main GlobalRestExceptionHandler.java)
  // (AUTH_MFA_REQUIRED đã khai báo ở nhóm AUTH phía trên với requiresMfa: true)
  PAYMENT_UNAUTHENTICATED: createEntry('Phiên đăng nhập đã hết hạn hoặc thiếu xác thực thanh toán. Vui lòng đăng nhập lại.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  PAYMENT_FORBIDDEN: createEntry('Bạn không có quyền thực hiện thao tác thanh toán/tài chính này (cần đúng phạm vi hoặc vai trò Vận hành tài chính).', {
    category: 'permission',
    retryable: false,
  }),
  PAYMENT_INVALID_INPUT: createEntry('Thông tin yêu cầu thanh toán không hợp lệ. Vui lòng kiểm tra lại.', {
    category: 'validation',
    retryable: false,
  }),
  PAYMENT_NOT_FOUND: createEntry('Không tìm thấy giao dịch thanh toán yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  PAYMENT_ATTEMPT_NOT_FOUND: createEntry('Không tìm thấy lượt giao dịch thanh toán tương ứng.', {
    category: 'business',
    retryable: false,
  }),
  PAYMENT_AMOUNT_MISMATCH: createEntry('Số tiền thanh toán không khớp với giá trị đơn hàng. Vui lòng kiểm tra lại.', {
    category: 'conflict',
    retryable: false,
  }),
  PAYMENT_IDEMPOTENCY_CONFLICT: createEntry('Yêu cầu thanh toán/hoàn tiền bị xung đột khóa giao dịch trước đó. Vui lòng tải lại và thử lại.', {
    category: 'conflict',
    retryable: true,
  }),
  UNSUPPORTED_PAYMENT_METHOD: createEntry('Phương thức thanh toán này hiện không được hệ thống hỗ trợ.', {
    category: 'validation',
    retryable: false,
  }),
  INVALID_VNPAY_SIGNATURE: createEntry('Chữ ký xác thực phản hồi từ cổng VNPAY không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  PAYMENT_EXPIRED: createEntry('Phiên thanh toán VNPAY QR đã hết hạn. Vui lòng tạo lại mã QR.', {
    category: 'business',
    retryable: false,
  }),
  PAYMENT_ALREADY_COMPLETED: createEntry('Giao dịch này đã được thanh toán thành công trước đó.', {
    category: 'conflict',
    retryable: false,
  }),
  REFUND_AMOUNT_INVALID: createEntry('Số tiền hoàn trả vượt quá số tiền có thể hoàn của giao dịch.', {
    category: 'conflict',
    retryable: false,
  }),
  REFUND_STATE_INVALID: createEntry('Trạng thái giao dịch hiện tại không cho phép tạo lệnh hoàn tiền.', {
    category: 'conflict',
    retryable: false,
  }),
  REFUND_NOT_FOUND: createEntry('Không tìm thấy yêu cầu hoàn tiền tương ứng.', {
    category: 'business',
    retryable: false,
  }),
  REFUND_AMOUNT_MISMATCH: createEntry('Số tiền hoàn trả không khớp với dữ liệu đối soát.', {
    category: 'conflict',
    retryable: false,
  }),
  WALLET_NOT_FOUND: createEntry('Không tìm thấy ví doanh thu của gian hàng trong hệ thống.', {
    category: 'business',
    retryable: false,
  }),
  WALLET_INSUFFICIENT_BALANCE: createEntry('Số dư khả dụng trong ví không đủ để thực hiện yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  WALLET_BANK_ACCOUNT_UNVERIFIED: createEntry('Tài khoản ngân hàng chưa được phê duyệt, không thể rút tiền.', {
    category: 'business',
    retryable: false,
  }),
  SELLER_WALLET_RECOVERY_REQUIRED: createEntry(
    'Ví gian hàng cần được kiểm tra và khôi phục trước khi tiếp tục. Vui lòng liên hệ bộ phận hỗ trợ.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  SHOP_ELIGIBILITY_UNAVAILABLE: createEntry(
    'Hệ thống chưa thể xác minh điều kiện của gian hàng. Vui lòng thử lại sau.',
    {
      category: 'server',
      retryable: true,
    }
  ),
  SETTLEMENT_BATCH_NOT_FOUND: createEntry('Không tìm thấy đợt quyết toán yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  SETTLEMENT_BATCH_INVALID_STATE: createEntry('Trạng thái đợt quyết toán hiện tại không cho phép thử lại.', {
    category: 'conflict',
    retryable: false,
  }),
  FINANCE_EXPORT_NOT_FOUND: createEntry('Tệp báo cáo tài chính không tồn tại hoặc đường dẫn tải đã hết hạn. Vui lòng xuất lại.', {
    category: 'business',
    retryable: true,
  }),
  REQUEST_ALREADY_PROCESSING: createEntry('Yêu cầu trước đó đang được hệ thống xử lý. Vui lòng đợi giây lát rồi thử lại.', {
    category: 'conflict',
    retryable: true,
  }),
  MISSING_REQUIRED_PARAMETER: createEntry('Thiếu tham số truy vấn bắt buộc. Vui lòng tải lại trang và thử lại.', {
    category: 'validation',
    retryable: false,
  }),
  MISSING_REQUIRED_HEADER: createEntry('Thiếu thông tin xác thực yêu cầu bắt buộc. Vui lòng thử lại.', {
    category: 'validation',
    retryable: false,
  }),

  // SELLER SHOP & KYC (ecommerce-taca/user-auth-service@main GlobalExceptionHandler.java)
  SHOP_ALREADY_EXISTS: createEntry('Tài khoản này đã đăng ký gian hàng trước đó.', {
    category: 'conflict',
    retryable: false,
  }),
  SHOP_SLUG_EXISTS: createEntry('Đường dẫn (slug) gian hàng này đã được sử dụng. Vui lòng chọn tên hoặc đường dẫn khác.', {
    category: 'conflict',
    retryable: false,
  }),
  SHOP_NOT_FOUND: createEntry('Không tìm thấy thông tin gian hàng trên hệ thống.', {
    category: 'business',
    retryable: false,
  }),
  SHOP_INVALID_STATE: createEntry('Trạng thái gian hàng hiện tại không cho phép thực hiện thao tác này.', {
    category: 'conflict',
    retryable: false,
  }),
  SHOP_WAREHOUSE_MISSING: createEntry('Gian hàng chưa hoàn tất địa chỉ kho lấy hàng.', {
    category: 'business',
    retryable: false,
  }),
  BANK_ACCOUNT_INVALID: createEntry('Thông tin ngân hàng hoặc số tài khoản thụ hưởng không hợp lệ theo danh mục hệ thống.', {
    category: 'conflict',
    retryable: false,
  }),
  SELLER_PROFILE_INCOMPLETE: createEntry('Vui lòng hoàn tất thông tin hồ sơ gian hàng trước khi nộp xét duyệt KYC.', {
    category: 'business',
    retryable: false,
  }),
  KYC_ALREADY_SUBMITTED: createEntry('Hồ sơ KYC đang chờ duyệt, không thể gửi trùng lặp.', {
    category: 'conflict',
    retryable: false,
  }),
  KYC_ALREADY_PENDING: createEntry('Hồ sơ KYC của gian hàng đang trong trạng thái chờ duyệt.', {
    category: 'conflict',
    retryable: false,
  }),
  KYC_CASE_NOT_FOUND: createEntry('Không tìm thấy hồ sơ xét duyệt KYC tương ứng.', {
    category: 'business',
    retryable: false,
  }),
  KYC_DECISION_INVALID: createEntry('Quyết định thẩm định KYC không hợp lệ hoặc hồ sơ không còn ở trạng thái chờ duyệt.', {
    category: 'conflict',
    retryable: false,
  }),
  KYC_DOCUMENT_BLURRY: createEntry('Ảnh chụp giấy tờ chưa rõ nét. Vui lòng chụp lại rõ thông tin.', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_REQUIRED: createEntry('Vui lòng tải lên đầy đủ giấy tờ pháp lý bắt buộc trước khi gửi xét duyệt.', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_REQUEST_INVALID: createEntry('Thông tin tệp tài liệu KYC không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_TYPE_UNSUPPORTED: createEntry('Loại giấy tờ KYC này hiện chưa được hệ thống hỗ trợ.', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_FILENAME_INVALID: createEntry('Tên tệp tài liệu KYC không hợp lệ. Vui lòng đổi tên tệp không chứa ký tự đặc biệt.', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_CONTENT_TYPE_UNSUPPORTED: createEntry('Định dạng tệp không được hỗ trợ. Chỉ chấp nhận PDF, JPG hoặc PNG.', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_SIZE_INVALID: createEntry('Kích thước tệp tài liệu KYC không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_TOO_LARGE: createEntry('Dung lượng tệp vượt quá giới hạn cho phép (tối đa 10MB).', {
    category: 'validation',
    retryable: false,
  }),
  KYC_DOCUMENT_CHECKSUM_INVALID: createEntry('Mã kiểm tra toàn vẹn tệp (SHA-256) không khớp. Vui lòng tải lại tệp.', {
    category: 'validation',
    retryable: true,
  }),
  KYC_DOCUMENT_DUPLICATE: createEntry('Tài liệu này đã được tải lên trước đó.', {
    category: 'conflict',
    retryable: false,
  }),
  KYC_DOCUMENT_STATE_INVALID: createEntry('Trạng thái tài liệu KYC không cho phép thực hiện thao tác này.', {
    category: 'conflict',
    retryable: false,
  }),
  KYC_DOCUMENT_VERIFICATION_FAILED: createEntry('Xác minh tệp tài liệu KYC thất bại. Vui lòng kiểm tra lại tệp và tải lên lại.', {
    category: 'validation',
    retryable: true,
  }),
  KYC_DOCUMENT_UPLOAD_INCOMPLETE: createEntry('Quá trình tải tệp lên máy chủ lưu trữ chưa hoàn tất. Vui lòng thử lại.', {
    category: 'conflict',
    retryable: true,
  }),
  KYC_DOCUMENT_LIMIT_REACHED: createEntry('Bạn đã đạt giới hạn số lượng tài liệu KYC tối đa cho hồ sơ này.', {
    category: 'business',
    retryable: false,
  }),
  KYC_DOCUMENT_NOT_FOUND: createEntry('Không tìm thấy tài liệu KYC yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  KYC_DOCUMENT_DELETE_NOT_ALLOWED: createEntry('Không thể xóa tài liệu khi hồ sơ đang chờ duyệt hoặc đã được phê duyệt.', {
    category: 'conflict',
    retryable: false,
  }),
  KYC_DOCUMENT_ALREADY_COMPLETED: createEntry('Tài liệu KYC này đã hoàn tất tải lên trước đó.', {
    category: 'conflict',
    retryable: false,
  }),
  KYC_STORAGE_UNAVAILABLE: createEntry('Không thể truy cập tài liệu KYC lúc này. Vui lòng thử lại.', {
    category: 'server',
    retryable: true,
  }),

  // PRODUCT & CATEGORY (ecommerce-taca/Product-Catalog-Service@develop)
  PRODUCT_INVALID_INPUT: createEntry('Thông tin sản phẩm hoặc tham số truy vấn không hợp lệ. Vui lòng kiểm tra lại.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_UNAUTHENTICATED: createEntry('Vui lòng đăng nhập để thực hiện thao tác với sản phẩm.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  PRODUCT_FORBIDDEN: createEntry('Bạn không có quyền thao tác với sản phẩm hoặc danh mục này.', {
    category: 'permission',
    retryable: false,
  }),
  PRODUCT_NOT_FOUND: createEntry('Sản phẩm không tồn tại hoặc đã bị xóa.', {
    category: 'business',
    retryable: false,
  }),
  PRODUCT_UNAVAILABLE: createEntry('Sản phẩm hiện không khả dụng.', {
    category: 'business',
    retryable: false,
  }),
  PRODUCT_STATE_INVALID: createEntry('Trạng thái sản phẩm hiện tại không cho phép thực hiện thao tác này.', {
    category: 'conflict',
    retryable: false,
  }),
  PRODUCT_INVALID_STATUS: createEntry('Trạng thái sản phẩm không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_VERSION_CONFLICT: createEntry('Sản phẩm vừa được cập nhật ở phiên khác. Vui lòng tải lại phiên bản mới nhất.', {
    category: 'conflict',
    retryable: true,
  }),
  PRODUCT_SLUG_CONFLICT: createEntry('Đường dẫn (slug) sản phẩm đã tồn tại trong gian hàng. Vui lòng chọn tên hoặc đường dẫn khác.', {
    category: 'conflict',
    retryable: false,
  }),
  PRODUCT_ARCHIVED: createEntry('Sản phẩm đã được lưu trữ vĩnh viễn và không thể chỉnh sửa hoặc đăng bán lại.', {
    category: 'conflict',
    retryable: false,
  }),
  PRODUCT_BLOCKED: createEntry('Sản phẩm đang bị khóa bởi quản trị viên, không thể chỉnh sửa hoặc tự mở bán.', {
    category: 'permission',
    retryable: false,
  }),
  PRODUCT_KYC_REQUIRED: createEntry('Gian hàng cần hoàn tất và được phê duyệt KYC trước khi đăng bán sản phẩm.', {
    category: 'business',
    retryable: false,
  }),
  PRODUCT_SHOP_SUSPENDED: createEntry('Sản phẩm hiện không khả dụng do cửa hàng đang tạm ngưng hoạt động.', {
    category: 'permission',
    retryable: false,
  }),
  PRODUCT_CATEGORY_INVALID: createEntry('Danh mục đã chọn không hợp lệ hoặc đã ngừng hoạt động.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_CATEGORY_REQUIRED: createEntry('Vui lòng chọn danh mục chính hợp lệ cho sản phẩm trước khi đăng bán.', {
    category: 'validation',
    retryable: false,
  }),
  CATEGORY_NOT_FOUND: createEntry('Không tìm thấy danh mục sản phẩm yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  CATEGORY_SLUG_CONFLICT: createEntry('Đường dẫn (slug) danh mục này đã tồn tại trên hệ thống.', {
    category: 'conflict',
    retryable: false,
  }),
  CATEGORY_DEPTH_EXCEEDED: createEntry('Cây danh mục vượt quá độ sâu tối đa cho phép (tối đa 5 cấp).', {
    category: 'validation',
    retryable: false,
  }),
  CATEGORY_CYCLE_DETECTED: createEntry('Không thể chọn danh mục con làm danh mục cha (gây vòng lặp phân cấp).', {
    category: 'validation',
    retryable: false,
  }),
  CATEGORY_HAS_CHILDREN: createEntry('Không thể lưu trữ danh mục khi vẫn còn danh mục con đang hoạt động.', {
    category: 'conflict',
    retryable: false,
  }),
  CATEGORY_HAS_PRODUCTS: createEntry('Không thể lưu trữ danh mục khi vẫn còn sản phẩm đang gắn vào danh mục này.', {
    category: 'conflict',
    retryable: false,
  }),
  CATEGORY_ARCHIVED: createEntry('Danh mục này đã được lưu trữ nên không thể chỉnh sửa.', {
    category: 'conflict',
    retryable: false,
  }),
  PRODUCT_ATTRIBUTE_INVALID: createEntry('Thuộc tính hoặc giá trị phân loại sản phẩm không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_SKU_DUPLICATE: createEntry('Mã SKU hoặc tổ hợp biến thể bị trùng lặp. Vui lòng kiểm tra lại.', {
    category: 'conflict',
    retryable: false,
  }),
  PRODUCT_SKU_REQUIRED: createEntry('Sản phẩm phải có ít nhất một biến thể SKU đang hoạt động để đăng bán.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_SKU_INVALID: createEntry('Thông tin biến thể SKU không hợp lệ. Vui lòng kiểm tra lại mã SKU và giá bán.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_SKU_LIMIT_EXCEEDED: createEntry('Số lượng biến thể SKU vượt quá giới hạn cho phép của một sản phẩm.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_TITLE_REQUIRED: createEntry('Vui lòng nhập tên sản phẩm hợp lệ trước khi đăng bán.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_DESCRIPTION_INVALID: createEntry('Mô tả sản phẩm không hợp lệ hoặc chưa đạt yêu cầu độ dài.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_PRICE_INVALID: createEntry('Giá bán sản phẩm không hợp lệ. Vui lòng nhập số tiền lớn hơn 0.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_MEDIA_REQUIRED: createEntry('Sản phẩm cần có ít nhất một ảnh bìa hợp lệ (đã hoàn tất tải lên) trước khi đăng bán.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_MEDIA_INVALID: createEntry('Tệp hình ảnh/video không hợp lệ hoặc chưa vượt qua bước kiểm tra an toàn.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_MEDIA_LIMIT_EXCEEDED: createEntry('Số lượng hình ảnh/video vượt quá giới hạn cho phép cho một sản phẩm.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_EXPORT_TOO_LARGE: createEntry('Số lượng sản phẩm xuất vượt quá giới hạn 10.000 dòng. Vui lòng lọc hẹp lại.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_IMPORT_INVALID_FILE: createEntry('Tệp Excel nhập sản phẩm không đúng định dạng hoặc vượt quá dung lượng cho phép.', {
    category: 'validation',
    retryable: false,
  }),
  PRODUCT_IMPORT_JOB_RUNNING: createEntry('Gian hàng đang có một tiến trình nhập sản phẩm chạy. Vui lòng đợi hoàn tất trước khi tải tệp mới.', {
    category: 'conflict',
    retryable: true,
  }),
  PRODUCT_IMPORT_JOB_NOT_FOUND: createEntry('Không tìm thấy tiến trình nhập sản phẩm yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  PRODUCT_IMPORT_SERVICE_UNAVAILABLE: createEntry('Dịch vụ nhập/xuất tệp sản phẩm tạm thời chưa sẵn sàng. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  PRODUCT_INTERNAL_ERROR: createEntry('Hệ thống danh mục sản phẩm đang gặp sự cố. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // RATING & COMMENT (ecommerce-taca/rating-comment-service@develop http-exception.filter.ts)
  REVIEW_INVALID_INPUT: createEntry('Nội dung hoặc số sao đánh giá không hợp lệ. Vui lòng kiểm tra lại.', {
    category: 'validation',
    retryable: false,
  }),
  REVIEW_MEDIA_INVALID: createEntry('Hình ảnh đính kèm đánh giá không hợp lệ hoặc chưa sẵn sàng.', {
    category: 'validation',
    retryable: false,
  }),
  REVIEW_UNAUTHENTICATED: createEntry('Vui lòng đăng nhập để gửi hoặc quản lý đánh giá.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  REVIEW_FORBIDDEN: createEntry('Bạn không có quyền xem hoặc thao tác với đánh giá này.', {
    category: 'permission',
    retryable: false,
  }),
  REVIEW_NOT_FOUND: createEntry('Không tìm thấy đánh giá yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  REVIEW_REPLY_NOT_FOUND: createEntry('Không tìm thấy phản hồi đánh giá yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  REVIEW_NOT_ELIGIBLE: createEntry('Chỉ có thể đánh giá sản phẩm sau khi đơn hàng đã được giao thành công.', {
    category: 'conflict',
    retryable: false,
  }),
  REVIEW_ALREADY_EXISTS: createEntry('Bạn đã đánh giá sản phẩm này cho đơn hàng này trước đó.', {
    category: 'conflict',
    retryable: false,
  }),
  REVIEW_EDIT_EXPIRED: createEntry('Đã quá thời hạn 30 ngày để chỉnh sửa đánh giá này.', {
    category: 'conflict',
    retryable: false,
  }),
  REVIEW_REPLY_ALREADY_EXISTS: createEntry('Đánh giá này đã có phản hồi từ người bán.', {
    category: 'conflict',
    retryable: false,
  }),
  REVIEW_MEDIA_LIMIT_EXCEEDED: createEntry('Bạn chỉ có thể đính kèm tối đa 6 hình ảnh cho mỗi đánh giá.', {
    category: 'conflict',
    retryable: false,
  }),
  REVIEW_VERSION_CONFLICT: createEntry('Đánh giá vừa được cập nhật ở nơi khác. Vui lòng tải lại trước khi lưu.', {
    category: 'conflict',
    retryable: true,
  }),
  REVIEW_DEPENDENCY_UNAVAILABLE: createEntry('Hệ thống đang đồng bộ trạng thái đơn hàng đã giao. Vui lòng thử gửi đánh giá lại sau giây lát.', {
    category: 'server',
    retryable: true,
  }),
  REVIEW_INTERNAL_ERROR: createEntry('Hệ thống đánh giá đang gặp sự cố. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // SEARCH & REINDEX (ecommerce-taca/search-service@main error-codes.ts & reindex/enums.ts)
  SEARCH_INVALID_INPUT: createEntry('Tham số tìm kiếm chưa hợp lệ. Vui lòng kiểm tra lại bộ lọc hoặc từ khóa.', {
    category: 'validation',
    retryable: false,
  }),
  SEARCH_QUERY_TOO_LONG: createEntry('Từ khóa tìm kiếm quá dài (tối đa 200 ký tự). Vui lòng rút gọn từ khóa.', {
    category: 'validation',
    retryable: false,
  }),
  SEARCH_UNAVAILABLE: createEntry('Hệ thống tìm kiếm tạm thời không khả dụng. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  SEARCH_TIMEOUT: createEntry('Tìm kiếm mất quá nhiều thời gian phản hồi. Vui lòng thử lại.', {
    category: 'timeout',
    retryable: true,
  }),
  SEARCH_INDEX_NOT_READY: createEntry('Dữ liệu tìm kiếm đang được khởi tạo. Vui lòng thử lại sau ít phút.', {
    category: 'server',
    retryable: true,
  }),
  SEARCH_ADMIN_FORBIDDEN: createEntry('Bạn không có quyền quản trị tìm kiếm hoặc thiếu xác thực 2FA Step-Up.', {
    category: 'permission',
    retryable: false,
  }),
  SEARCH_REINDEX_CONFLICT: createEntry('Đang có một tiến trình đồng bộ chỉ mục tìm kiếm khác chạy. Vui lòng chờ hoàn tất.', {
    category: 'conflict',
    retryable: true,
  }),
  SEARCH_REINDEX_NOT_FOUND: createEntry('Không tìm thấy tiến trình đồng bộ tìm kiếm yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  SEARCH_EVENT_INVALID: createEntry('Sự kiện đồng bộ tìm kiếm không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  SEARCH_EVENT_VERSION_OLD: createEntry('Sự kiện đồng bộ cũ đã được hệ thống bỏ qua.', {
    category: 'business',
    retryable: false,
  }),
  SEARCH_INTERNAL_ERROR: createEntry('Hệ thống tìm kiếm đang bận. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  REINDEX_GATE_COUNT_MISMATCH: createEntry('Kiểm tra sau đồng bộ thất bại: số lượng sản phẩm trên chỉ mục mới không khớp nguồn.', {
    category: 'conflict',
    retryable: true,
  }),
  REINDEX_GATE_VERSION_REGRESSION: createEntry('Kiểm tra sau đồng bộ thất bại: phát hiện dữ liệu chỉ mục mới cũ hơn chỉ mục hiện tại.', {
    category: 'conflict',
    retryable: true,
  }),
  REINDEX_GATE_SMOKE_FAILED: createEntry('Kiểm tra truy vấn mẫu sau đồng bộ thất bại, hệ thống giữ nguyên chỉ mục hiện tại.', {
    category: 'conflict',
    retryable: true,
  }),
  REINDEX_SOURCE_UNAVAILABLE: createEntry('Nguồn dữ liệu đồng bộ tìm kiếm tạm thời không khả dụng.', {
    category: 'server',
    retryable: true,
  }),
  REINDEX_TIMEOUT: createEntry('Tiến trình đồng bộ tìm kiếm vượt quá thời gian cho phép.', {
    category: 'timeout',
    retryable: true,
  }),
  REINDEX_WORKER_ERROR: createEntry('Tiến trình đồng bộ tìm kiếm gặp lỗi nội bộ khi xử lý dữ liệu.', {
    category: 'server',
    retryable: true,
  }),

  // NOTIFICATION (ecommerce-taca/notification-service@develop error-code.ts)
  NOTIFICATION_INVALID_INPUT: createEntry('Thông tin cài đặt hoặc truy vấn thông báo không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  NOTIFICATION_UNAUTHENTICATED: createEntry('Vui lòng đăng nhập để xem và cài đặt thông báo.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  NOTIFICATION_FORBIDDEN: createEntry('Bạn không có quyền truy cập nhật ký hoặc thao tác thông báo này.', {
    category: 'permission',
    retryable: false,
  }),
  NOTIFICATION_NOT_FOUND: createEntry('Không tìm thấy thông báo yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  NOTIFICATION_TEMPLATE_NOT_FOUND: createEntry('Mẫu thông báo không tồn tại trong hệ thống.', {
    category: 'conflict',
    retryable: false,
  }),
  NOTIFICATION_CHANNEL_DISABLED: createEntry('Kênh nhận thông báo này hiện đã bị tắt.', {
    category: 'conflict',
    retryable: false,
  }),
  NOTIFICATION_PREFERENCE_LOCKED: createEntry('Không thể tắt thông báo bảo mật bắt buộc.', {
    category: 'permission',
    retryable: false,
  }),
  NOTIFICATION_PROVIDER_UNAVAILABLE: createEntry('Nhà cung cấp gửi thông báo đang tạm thời không khả dụng.', {
    category: 'server',
    retryable: true,
  }),
  NOTIFICATION_DELIVERY_FAILED: createEntry('Gửi thông báo thất bại. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  NOTIFICATION_IDEMPOTENCY_CONFLICT: createEntry('Yêu cầu thông báo trùng lặp nhưng dữ liệu không khớp.', {
    category: 'conflict',
    retryable: false,
  }),
  NOTIFICATION_INTERNAL_ERROR: createEntry('Hệ thống thông báo đang bận. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // INVENTORY (apps/seller/src/features/inventory/services/seller-inventory.api.js)
  INVENTORY_INVALID_INPUT: createEntry('Tham số truy vấn hoặc định dạng mã không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  INVENTORY_ADJUSTMENT_INVALID: createEntry(
    'Dữ liệu điều chỉnh tồn kho không hợp lệ. Vui lòng kiểm tra lại số lượng và lý do.',
    {
      category: 'validation',
      retryable: false,
    }
  ),
  INVENTORY_UNAUTHENTICATED: createEntry('Phiên đăng nhập đã hết hạn hoặc thiếu xác thực.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  INVENTORY_FORBIDDEN: createEntry('Bạn không có quyền hoặc sai phạm vi gian hàng cho SKU này.', {
    category: 'permission',
    retryable: false,
  }),
  INVENTORY_SKU_NOT_FOUND: createEntry('Không tìm thấy SKU trong hệ thống tồn kho.', {
    category: 'business',
    retryable: false,
  }),
  INVENTORY_SKU_DISABLED: createEntry('SKU đang tạm khóa hoặc lưu trữ, không thể điều chỉnh tồn kho.', {
    category: 'business',
    retryable: false,
  }),
  INVENTORY_STOCK_INSUFFICIENT: createEntry('Số lượng tồn kho khả dụng không đủ cho thao tác này.', {
    category: 'business',
    retryable: false,
  }),
  INVENTORY_RESERVATION_NOT_FOUND: createEntry('Không tìm thấy bản ghi giữ hàng.', {
    category: 'business',
    retryable: false,
  }),
  INVENTORY_RESERVATION_STATE_INVALID: createEntry('Trạng thái giữ hàng không hợp lệ cho thao tác hiện tại.', {
    category: 'business',
    retryable: false,
  }),
  INVENTORY_RESERVATION_EXPIRED: createEntry('Lệnh giữ hàng đã hết hạn.', {
    category: 'business',
    retryable: false,
  }),
  INVENTORY_IDEMPOTENCY_CONFLICT: createEntry('Yêu cầu điều chỉnh bị xung đột khóa giao dịch. Vui lòng thử lại.', {
    category: 'conflict',
    retryable: true,
  }),
  INVENTORY_CONCURRENCY_CONFLICT: createEntry(
    'Tồn kho SKU vừa thay đổi ở phiên khác. Vui lòng tải lại dữ liệu mới nhất trước khi điều chỉnh.',
    {
      category: 'conflict',
      retryable: true,
    }
  ),
  INVENTORY_DEPENDENCY_UNAVAILABLE: createEntry('Dịch vụ tồn kho tạm thời bận. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  INVENTORY_INTERNAL_ERROR: createEntry('Lỗi hệ thống dịch vụ tồn kho. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // SHIPMENT (ecommerce-taca/shipment-service GlobalExceptionHandler.java & shipment.md §4)
  SHIPMENT_INVALID_INPUT: createEntry('Thông tin vận chuyển không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  SHIPMENT_CURRENCY_MISMATCH: createEntry('Đơn vị tiền tệ vận chuyển không khớp với đơn hàng.', {
    category: 'validation',
    retryable: false,
  }),
  SHIPMENT_CARRIER_UNAVAILABLE_FOR_ORDER: createEntry(
    'Đơn vị vận chuyển đã chọn hiện không khả dụng cho đơn hàng này. Vui lòng chọn hãng khác.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  SHIPMENT_PARCEL_DATA_MISSING: createEntry(
    'Sản phẩm trong đơn chưa được khai báo khối lượng hoặc kích thước đóng gói ước tính. Vui lòng cập nhật trước khi tạo vận đơn.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  SHIPMENT_WEBHOOK_INVALID: createEntry('Tín hiệu cập nhật từ hãng vận chuyển không hợp lệ.', {
    category: 'validation',
    retryable: false,
  }),
  SHIPMENT_UNAUTHENTICATED: createEntry('Vui lòng đăng nhập để xem thông tin vận chuyển.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  SHIPMENT_FORBIDDEN: createEntry('Bạn không có quyền xem thông tin vận đơn này.', {
    category: 'permission',
    retryable: false,
  }),
  SHIPMENT_NOT_FOUND: createEntry('Đơn hàng chưa có thông tin vận đơn.', {
    category: 'business',
    retryable: false,
  }),
  SHIPMENT_STATE_INVALID: createEntry('Trạng thái vận đơn không hợp lệ cho thao tác này.', {
    category: 'business',
    retryable: false,
  }),
  SHIPMENT_ALREADY_EXISTS: createEntry(
    'Đơn hàng này đã có vận đơn. Vui lòng tải lại để xem mã vận đơn mới nhất.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  SHIPMENT_TRACKING_CONFLICT: createEntry(
    'Mã vận đơn bị xung đột trên hệ thống. Vui lòng tải lại hoặc liên hệ hỗ trợ.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  SHIPMENT_IDEMPOTENCY_CONFLICT: createEntry(
    'Yêu cầu tạo vận đơn bị xung đột dữ liệu. Vui lòng kiểm tra lại và thực hiện lại.',
    {
      category: 'conflict',
      retryable: false,
    }
  ),
  SHIPMENT_CARRIER_INVALID_QUOTE: createEntry(
    'Báo giá vận chuyển không hợp lệ. Vui lòng tải lại biểu phí hãng vận chuyển.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  SHIPMENT_CARRIER_MISMATCH: createEntry(
    'Hãng vận chuyển không khớp với báo giá đã chọn. Vui lòng tải lại biểu phí.',
    {
      category: 'business',
      retryable: false,
    }
  ),
  SHIPMENT_CARRIER_QUOTE_EXPIRED: createEntry(
    'Báo giá hãng vận chuyển đã hết hạn. Vui lòng tải lại biểu phí mới nhất.',
    {
      category: 'business',
      retryable: true,
    }
  ),
  SHIPMENT_CARRIER_UNAVAILABLE: createEntry(
    'Đơn vị vận chuyển đang tạm ngưng kết nối. Vui lòng chọn hãng khác hoặc thử lại sau.',
    {
      category: 'server',
      retryable: true,
    }
  ),
  SHIPMENT_CARRIER_TIMEOUT: createEntry(
    'Đơn vị vận chuyển phản hồi quá thời gian quy định. Vui lòng kiểm tra trạng thái đơn trước khi thử lại.',
    {
      category: 'timeout',
      retryable: true,
    }
  ),
  SHIPMENT_INTERNAL_ERROR: createEntry('Hệ thống vận chuyển đang gặp sự cố. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // MESSAGE SERVICE (ecommerce-taca/message-service specs/openapi.yaml)
  MESSAGE_INVALID_INPUT: createEntry('Nội dung hoặc thông tin tin nhắn không hợp lệ. Vui lòng kiểm tra lại.', {
    category: 'validation',
    retryable: false,
  }),
  MESSAGE_UNAUTHENTICATED: createEntry('Vui lòng đăng nhập để sử dụng tính năng nhắn tin.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  MESSAGE_FORBIDDEN: createEntry('Bạn không có quyền truy cập hoặc thao tác trong cuộc trò chuyện này.', {
    category: 'permission',
    retryable: false,
  }),
  CONVERSATION_NOT_FOUND: createEntry('Không tìm thấy cuộc trò chuyện này hoặc đã bị gỡ bỏ.', {
    category: 'business',
    retryable: false,
  }),
  CONVERSATION_CLOSED: createEntry('Cuộc trò chuyện này đã đóng nên không thể gửi thêm tin nhắn mới.', {
    category: 'business',
    retryable: false,
  }),
  MESSAGE_NOT_FOUND: createEntry('Không tìm thấy tin nhắn yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  MESSAGE_EDIT_EXPIRED: createEntry('Đã quá thời hạn 15 phút để chỉnh sửa tin nhắn này.', {
    category: 'business',
    retryable: false,
  }),
  MESSAGE_IDEMPOTENCY_CONFLICT: createEntry('Tin nhắn đang được xử lý hoặc bị trùng yêu cầu. Vui lòng chờ giây lát.', {
    category: 'conflict',
    retryable: true,
  }),
  MESSAGE_VERSION_CONFLICT: createEntry('Tin nhắn vừa được cập nhật ở nơi khác. Hệ thống đang đồng bộ lại nội dung mới nhất.', {
    category: 'conflict',
    retryable: true,
  }),
  MESSAGE_ATTACHMENT_INVALID: createEntry('Tệp đính kèm không hợp lệ hoặc sai định dạng (chỉ hỗ trợ JPG, PNG, WEBP, GIF, PDF, TXT tối đa 20MB).', {
    category: 'validation',
    retryable: false,
  }),
  MESSAGE_ATTACHMENT_LIMIT_EXCEEDED: createEntry('Bạn đã vượt quá số lượng tệp đính kèm cho phép trong một tin nhắn.', {
    category: 'validation',
    retryable: false,
  }),
  MESSAGE_RATE_LIMITED: createEntry('Bạn đang gửi tin nhắn quá nhanh. Vui lòng thử lại sau ít giây.', {
    category: 'rate_limit',
    retryable: true,
  }),
  MESSAGE_DEPENDENCY_UNAVAILABLE: createEntry('Dịch vụ tin nhắn tạm thời gián đoạn. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
  MESSAGE_INTERNAL_ERROR: createEntry('Hệ thống nhắn tin đang gặp sự cố. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),

  // RECOMMENDATION (recommendation-service app/errors.py & app/api/v1/*)
  RECOMMENDATION_INVALID_PLACEMENT: createEntry('Vị trí hiển thị gợi ý không hợp lệ (chỉ hỗ trợ HOME, PDP, CART).', {
    category: 'validation',
    retryable: false,
  }),
  RECOMMENDATION_MISSING_SEED_SKU: createEntry('Thiếu mã SKU sản phẩm gốc để tạo gợi ý liên quan.', {
    category: 'validation',
    retryable: false,
  }),
  RECOMMENDATION_INVALID_TELEMETRY_BATCH: createEntry('Dữ liệu sự kiện tương tác không hợp lệ (1–50 sự kiện mỗi lượt).', {
    category: 'validation',
    retryable: false,
  }),
  RECOMMENDATION_RATE_LIMITED: createEntry('Gửi sự kiện tương tác quá nhanh. Vui lòng thử lại sau.', {
    category: 'rate_limit',
    retryable: true,
  }),
  RECOMMENDATION_UNAUTHORIZED: createEntry('Vui lòng đăng nhập để truy cập chức năng quản trị gợi ý.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  RECOMMENDATION_FORBIDDEN: createEntry('Tài khoản của bạn không có quyền thực hiện thao tác quản trị gợi ý này.', {
    category: 'permission',
    retryable: false,
  }),
  RECOMMENDATION_MODEL_NOT_FOUND: createEntry('Không tìm thấy mô hình hoặc thử nghiệm gợi ý tương ứng.', {
    category: 'business',
    retryable: false,
  }),
  RECOMMENDATION_EXPERIMENT_CONFLICT: createEntry('Đã tồn tại một thử nghiệm đang chạy trên vị trí hiển thị này.', {
    category: 'conflict',
    retryable: false,
  }),

  // INVENTORY FORECAST (ecommerce-taca/inventory-forecast-service app/api/* & app/main.py)
  FORECAST_UNAUTHENTICATED: createEntry('Vui lòng đăng nhập để truy cập dữ liệu dự báo.', {
    category: 'authentication',
    requiresAuth: true,
    retryable: false,
  }),
  FORECAST_FORBIDDEN: createEntry('Bạn không có quyền truy cập dữ liệu dự báo này.', {
    category: 'permission',
    retryable: false,
  }),
  FORECAST_INVALID_CONFIG: createEntry('Cấu hình hoặc tham số dự báo không hợp lệ. Vui lòng kiểm tra lại.', {
    category: 'validation',
    retryable: false,
  }),
  FORECAST_INVALID_HORIZON: createEntry('Khoảng thời gian dự báo không hợp lệ (chỉ hỗ trợ 7, 14 hoặc 30 ngày).', {
    category: 'validation',
    retryable: false,
  }),
  FORECAST_SKU_NOT_FOUND: createEntry('Không tìm thấy dữ liệu dự báo cho SKU này.', {
    category: 'business',
    retryable: false,
  }),
  FORECAST_ALERT_NOT_FOUND: createEntry('Không tìm thấy cảnh báo nhập hàng yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  FORECAST_MODEL_NOT_FOUND: createEntry('Không tìm thấy mô hình dự báo yêu cầu.', {
    category: 'business',
    retryable: false,
  }),
  FORECAST_INTERNAL_ERROR: createEntry('Hệ thống dự báo tồn kho đang gặp sự cố. Vui lòng thử lại sau.', {
    category: 'server',
    retryable: true,
  }),
});

/**
 * Look up a verified business error entry by code and optional context.
 * @param {string|null|undefined} code
 * @param {{ context?: string }} [options]
 * @returns {{ code: string, message: string, category?: string, retryable?: boolean, requiresAuth?: boolean, requiresMfa?: boolean } | null}
 */
export const lookupBusinessError = (code, options = {}) => {
  if (!code || typeof code !== 'string') return null;
  const normalizedCode = code.trim().toUpperCase();
  if (!normalizedCode) return null;

  const entry = BUSINESS_ERROR_REGISTRY[normalizedCode];
  if (!entry) return null;

  const contextKey = typeof options?.context === 'string' ? options.context.trim().toLowerCase() : '';
  const contextMessage = contextKey && entry.contexts ? entry.contexts[contextKey] : null;

  return {
    code: normalizedCode,
    message: contextMessage || entry.message,
    category: entry.category,
    retryable: entry.retryable,
    requiresAuth: entry.requiresAuth,
    requiresMfa: entry.requiresMfa,
  };
};
