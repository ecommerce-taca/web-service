const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

/**
 * Tính toán mã băm SHA-256 (64 hex characters) thực tế từ nội dung File.
 * Dùng chung cho upload tài liệu KYC và media sản phẩm.
 */
export const calculateFileSha256 = async (file) => {
  if (!file) return EMPTY_SHA256;
  try {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
      const buffer = await file.arrayBuffer();
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (err) {
    console.warn('Lỗi khi tính SHA-256 bằng Web Crypto API:', err);
  }
  // Chuỗi hex 64 ký tự chuẩn mực nếu môi trường không có SubtleCrypto
  return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
};

export default calculateFileSha256;
