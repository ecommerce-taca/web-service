import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import sellerProductApi from '../../../services/seller-product.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../../../shared/utils/error-normalizer';
import { sanitizeMediaUrl } from '../../../../../../../../shared/utils/adapters/product.adapter';
import {
  buildAttributeLabelMap,
  buildReplaceSkusPayload,
  buildSingleSkuEntry,
  findExistingSingleSku,
  generateCartesianCombinations,
  generateSkusFromCombos,
  generateSkuCode,
  getStableAttributeKey,
  hasCombinationsChanged,
  initializeEditorSkuState,
  validateSkuShippingFields,
} from '../utils/skuGenerator';
import { UUID_REGEX, generateSafeSlug, flattenCategoryTree } from '../utils/productEditorHelpers';

export function useProductEditorForm({ product, onClose, onSave }) {
  const [step, setStep] = useState(1);
  const [spuName, setSpuName] = useState(product ? (product.title || product.name || '') : '');
  const [categoriesList, setCategoriesList] = useState([]);
  const [loadingCategories, setLoadingCategories] = useState(false);

  const flattenedCategories = useMemo(() => {
    return flattenCategoryTree(categoriesList);
  }, [categoriesList]);

  const [selectedCategory, setSelectedCategory] = useState(null);

  const objectUrlsRef = useRef(new Set());
  const timersRef = useRef(new Set());
  const isMountedRef = useRef(true);

  const scheduleTimer = useCallback((fn, delay) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      if (isMountedRef.current) fn();
    }, delay);
    timersRef.current.add(id);
    return id;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const urls = objectUrlsRef.current;
    const timers = timersRef.current;
    return () => {
      isMountedRef.current = false;
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    const fetchCategories = async () => {
      try {
        setLoadingCategories(true);
        const res = await sellerProductApi.getCategories();
        const raw = res?.data?.data ?? res?.data ?? res;
        const data = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
        if (isMounted && Array.isArray(data)) {
          setCategoriesList(data);
        }
      } catch (err) {
        console.error('Không thể tải danh mục sản phẩm:', err);
      } finally {
        if (isMounted) setLoadingCategories(false);
      }
    };
    fetchCategories();
    return () => {
      isMounted = false;
    };
  }, []);

  const defaultCategory = useMemo(() => {
    // 1. Khi sửa sản phẩm:
    if (product) {
      const initialCatId =
        product.categories?.primary_category_id ||
        product.primary_category_id ||
        product.category_id;
      // Nếu đã có primary_category_id là UUID hợp lệ, giữ nguyên
      if (initialCatId && UUID_REGEX.test(initialCatId)) {
        return initialCatId;
      }
      // Nếu có primary_category_id (dạng slug) hoặc category_name, đối chiếu trong cây danh mục
      if (flattenedCategories.length > 0) {
        const searchKey = initialCatId || '';
        const match = flattenedCategories.find(
          (c) =>
            (searchKey && (c.category_id === searchKey || c.slug === searchKey)) ||
            (product.category_name && (c.name === product.category_name || c.label === product.category_name || c.label?.includes(product.category_name)))
        );
        if (match && UUID_REGEX.test(match.category_id)) {
          return match.category_id;
        }
      }
    }

    // 2. Khi tạo sản phẩm mới: để người bán chủ động chọn danh mục phù hợp
    return '';
  }, [flattenedCategories, product]);

  // Derived state: ưu tiên lựa chọn chủ động của người dùng (kể cả khi người dùng chủ động chọn rỗng),
  // ngược lại dùng category mặc định đã được suy diễn
  const category = selectedCategory !== null ? selectedCategory : defaultCategory;

  const setCategory = useCallback((newCategory) => {
    if (!newCategory || UUID_REGEX.test(newCategory)) {
      setSelectedCategory(newCategory);
      return;
    }
    // Đảm bảo không lưu slug, luôn phân giải về category_id UUID
    const matched = flattenedCategories.find((c) => c.slug === newCategory || c.category_id === newCategory);
    if (matched && UUID_REGEX.test(matched.category_id)) {
      setSelectedCategory(matched.category_id);
    }
  }, [flattenedCategories]);

  const [brand, setBrand] = useState(product ? (product.brand || '') : '');
  const [spuCode, setSpuCode] = useState(product ? (product.spu_code || product.code || '') : '');
  const [skuPrefix, setSkuPrefix] = useState(product ? (product.spu_code || product.code || '') : '');
  const initialSkuState = useMemo(() => initializeEditorSkuState(product), [product]);
  const [isMultiVariant, setIsMultiVariantState] = useState(initialSkuState.isMultiVariant);
  const [singleSkuCode, setSingleSkuCode] = useState(initialSkuState.singleSkuCode);
  const [singleSkuPrice, setSingleSkuPrice] = useState(initialSkuState.singleSkuPrice);
  const singleSkuSnapshotRef = useRef(
    !initialSkuState.isMultiVariant ? findExistingSingleSku(initialSkuState.skus, initialSkuState.attributes) : null
  );
  const multiSkusSnapshotRef = useRef(
    initialSkuState.isMultiVariant ? initialSkuState.skus : null
  );
  const [currentProduct, setCurrentProduct] = useState(product);
  const [currentVersion, setCurrentVersion] = useState(() => Number(product?.version) || 1);
  const [description, setDescription] = useState(product ? (product.description || '') : '');
  const [descriptionError, setDescriptionError] = useState('');
  const [loading, setLoading] = useState(false);
  const [notification, setNotification] = useState(null);
  const [formError, setFormError] = useState(null);
  const [showConfirmClose, setShowConfirmClose] = useState(false);

  // Quản lý ảnh sản phẩm và S3 Presigned URL (#15, #16)
  const mediaIdMapRef = useRef(() => {
    const map = {};
    if (product?.media && Array.isArray(product.media)) {
      product.media.forEach((m) => {
        const u = sanitizeMediaUrl(m.url || m.public_url, { allowBlob: true });
        const mid = m.media_id || m._id || m.id;
        if (u && mid) map[u] = String(mid);
      });
    }
    return map;
  });
  const [images, setImages] = useState(() => {
    if (product?.media && Array.isArray(product.media) && product.media.length > 0) {
      return product.media
        .map((m) => sanitizeMediaUrl(m.url || m.public_url, { allowBlob: true }))
        .filter(Boolean);
    }
    if (product?.images && Array.isArray(product.images)) {
      return product.images
        .map((img) => sanitizeMediaUrl(typeof img === 'string' ? img : (img.url || img.public_url), { allowBlob: true }))
        .filter((img) => Boolean(img) && !img.includes('unsplash.com'));
    }
    return [];
  });
  const [coverImageUrl, setCoverImageUrl] = useState(() => {
    if (product?.media && Array.isArray(product.media) && product.media.length > 0) {
      const explicitCover = product.media.find(
        (m) => m.is_cover && sanitizeMediaUrl(m.url || m.public_url, { allowBlob: true })
      );
      return explicitCover ? sanitizeMediaUrl(explicitCover.url || explicitCover.public_url, { allowBlob: true }) : '';
    }
    if (product?.images && Array.isArray(product.images) && product.images.length > 0) {
      const first = product.images[0];
      return sanitizeMediaUrl(typeof first === 'string' ? first : (first?.url || first?.public_url || ''), { allowBlob: true });
    }
    return '';
  });
  const [uploadingImage, setUploadingImage] = useState(false);
  const imageInputRef = useRef(null);

  // Khởi tạo thuộc tính (ổn định theo attr.key; name/label chỉ dùng hiển thị)
  const [attributes, setAttributes] = useState(initialSkuState.attributes);

  const [newValueInputs, setNewValueInputs] = useState({});
  const [isAddAttrModalOpen, setIsAddAttrModalOpen] = useState(false);

  // Sinh Cartesian Product từ các thuộc tính (keyed theo attr.key)
  const generatedCombinations = useMemo(() => {
    return generateCartesianCombinations(attributes);
  }, [attributes]);

  const attrLabelMap = useMemo(() => buildAttributeLabelMap(attributes), [attributes]);

  // Khởi tạo danh sách SKU bảo toàn nguyên vẹn sku_id, seller_sku, giá, status
  const [skus, setSkus] = useState(initialSkuState.skus);

  // State hỗ trợ cập nhật hàng loạt cho SKU
  const [bulkPriceInput, setBulkPriceInput] = useState('');

  // Callbacks tối ưu kết hợp với SkuMatrixRow memoization
  const handleUpdateSkuCode = useCallback((skuId, val) => {
    setSkus(prev => prev.map(s => s.id === skuId ? { ...s, code: val, seller_sku: val } : s));
  }, []);

  const handleUpdateSkuPrice = useCallback((skuId, val) => {
    setSkus(prev => prev.map(s => s.id === skuId ? { ...s, price: val } : s));
  }, []);

  const handleUpdateSkuShipping = useCallback((skuId, field, val) => {
    setSkus(prev => prev.map(s => s.id === skuId ? { ...s, [field]: val } : s));
  }, []);

  const handleToggleSku = useCallback((skuId) => {
    setSkus(prev => prev.map(s => {
      if (s.id !== skuId || s.status === 'ARCHIVED') return s;
      const nextEnabled = !s.enabled;
      return {
        ...s,
        enabled: nextEnabled,
        status: nextEnabled ? 'ACTIVE' : 'INACTIVE',
      };
    }));
  }, []);

  const setIsMultiVariant = useCallback((multi) => {
    if (Boolean(multi) === isMultiVariant) return;
    if (!multi) {
      // Lưu snapshot multi SKUs hiện tại trước khi chuyển sang single
      multiSkusSnapshotRef.current = skus;
      const existingSingle =
        findExistingSingleSku(skus, attributes) ||
        singleSkuSnapshotRef.current;
      const nextSingle = buildSingleSkuEntry({
        existingSingle,
        singleSkuCode: existingSingle ? (existingSingle.seller_sku || existingSingle.code || '') : singleSkuCode,
        singleSkuPrice: existingSingle ? existingSingle.price : singleSkuPrice,
        spuCode,
      });
      setIsMultiVariantState(false);
      setSkus([nextSingle]);
      setSingleSkuCode(nextSingle.seller_sku || nextSingle.code || '');
      setSingleSkuPrice(nextSingle.price || '');
    } else {
      // Lưu snapshot single SKU hiện tại (kèm chỉnh sửa mới nhất) trước khi chuyển sang multi
      const currentSingle = findExistingSingleSku(skus, attributes);
      if (currentSingle) {
        singleSkuSnapshotRef.current = buildSingleSkuEntry({
          existingSingle: currentSingle,
          singleSkuCode,
          singleSkuPrice,
          spuCode,
        });
      }
      const existingPool = Array.isArray(multiSkusSnapshotRef.current)
        ? multiSkusSnapshotRef.current
        : skus;
      const synched = generateSkusFromCombos(
        generatedCombinations,
        existingPool,
        skuPrefix || spuCode,
        '',
        0,
        attributes
      );
      setIsMultiVariantState(true);
      setSkus(synched);
    }
  }, [attributes, generatedCombinations, isMultiVariant, singleSkuCode, singleSkuPrice, skuPrefix, skus, spuCode]);

  const handleRegenerateSkus = () => {
    if (!isMultiVariant) {
      const existingSingle = findExistingSingleSku(skus, attributes) || singleSkuSnapshotRef.current;
      const single = [
        buildSingleSkuEntry({
          existingSingle,
          singleSkuCode,
          singleSkuPrice,
          spuCode,
        }),
      ];
      setSkus(single);
      setNotification('Đã đồng bộ sản phẩm đơn tiêu chuẩn (1 SKU)!');
    } else {
      const newSkus = generateSkusFromCombos(
        generatedCombinations,
        skus,
        skuPrefix || spuCode,
        '',
        0,
        attributes
      );
      setSkus(newSkus);
      setNotification(`Đã sinh lại ${newSkus.length} biến thể SKU từ ${generatedCombinations.length} tổ hợp thuộc tính!`);
    }
    scheduleTimer(() => setNotification(null), 3000);
  };

  const handleFormatAllSkuCodes = () => {
    const formatted = skus.map((s, idx) => {
      const code = generateSkuCode(skuPrefix || spuCode, s.attributes, idx);
      return {
        ...s,
        code,
        seller_sku: code
      };
    });
    setSkus(formatted);
    setNotification('Đã tự động chuẩn hóa toàn bộ mã SKU theo tiền tố!');
    scheduleTimer(() => setNotification(null), 2500);
  };

  const handleApplyBulkPrice = () => {
    if (!bulkPriceInput.trim()) return;
    const clean = bulkPriceInput.replace(/\D/g, '');
    if (!clean) return;
    const formatted = Number(clean).toLocaleString('vi-VN');
    setSkus(skus.map(s => ({ ...s, price: formatted })));
    setNotification('Đã áp dụng giá bán cho tất cả SKU!');
    scheduleTimer(() => setNotification(null), 2500);
  };

  const handleToggleAllSkus = (enable) => {
    setSkus(prev => prev.map(s => {
      if (s.status === 'ARCHIVED') return s;
      return {
        ...s,
        enabled: enable,
        status: enable ? 'ACTIVE' : 'INACTIVE',
      };
    }));
  };

  const handleGoToStep = (targetStep) => {
    if (targetStep === 3) {
      if (!isMultiVariant) {
        const existingSingle = findExistingSingleSku(skus, attributes) || singleSkuSnapshotRef.current;
        setSkus([
          buildSingleSkuEntry({
            existingSingle,
            singleSkuCode,
            singleSkuPrice,
            spuCode,
          }),
        ]);
      } else if (hasCombinationsChanged(generatedCombinations, skus, attributes)) {
        const synched = generateSkusFromCombos(
          generatedCombinations,
          skus,
          skuPrefix || spuCode,
          '',
          0,
          attributes
        );
        setSkus(synched);
      }
    }
    setStep(targetStep);
  };

  const handleNextStep = () => {
    handleGoToStep(step + 1);
  };

  const handleAddValue = (attrId, directVal = null) => {
    const val = (directVal || newValueInputs[attrId] || '').trim();
    if (!val) return;
    const updatedAttrs = attributes.map(a =>
      a.id === attrId && !a.values.includes(val)
        ? { ...a, values: [...a.values, val] }
        : a
    );
    setAttributes(updatedAttrs);
    if (!directVal) {
      setNewValueInputs({ ...newValueInputs, [attrId]: '' });
    }

    // Reactive: Tự động cập nhật ma trận SKU ngay lập tức
    if (isMultiVariant) {
      const newCombos = generateCartesianCombinations(updatedAttrs);
      const synched = generateSkusFromCombos(
        newCombos,
        skus,
        skuPrefix || spuCode,
        '',
        0,
        updatedAttrs
      );
      setSkus(synched);
    }
  };

  const handleRemoveValue = (attrId, valToRemove) => {
    const updatedAttrs = attributes.map(a =>
      a.id === attrId ? { ...a, values: a.values.filter(v => v !== valToRemove) } : a
    );
    setAttributes(updatedAttrs);

    // Reactive: Tự động cập nhật ma trận SKU ngay lập tức
    if (isMultiVariant) {
      const newCombos = generateCartesianCombinations(updatedAttrs);
      const synched = generateSkusFromCombos(
        newCombos,
        skus,
        skuPrefix || spuCode,
        '',
        0,
        updatedAttrs
      );
      setSkus(synched);
    }
  };

  const handleRemoveAttribute = (attrId) => {
    const updatedAttrs = attributes.filter(a => a.id !== attrId);
    setAttributes(updatedAttrs);

    // Reactive: Tự động cập nhật ma trận SKU ngay lập tức
    if (isMultiVariant) {
      const newCombos = generateCartesianCombinations(updatedAttrs);
      const synched = generateSkusFromCombos(
        newCombos,
        skus,
        skuPrefix || spuCode,
        '',
        0,
        updatedAttrs
      );
      setSkus(synched);
    }
  };

  const handleAddNewAttribute = ({ key, name, display_as, values }) => {
    const maxId = attributes.reduce((max, a) => Math.max(max, Number(a.id) || 0), 0);
    const existingKeys = new Set(attributes.map((a, idx) => getStableAttributeKey(a, idx)));
    const baseKey = getStableAttributeKey({ key, name }, attributes.length);
    let uniqueKey = baseKey;
    let suffix = 2;
    while (existingKeys.has(uniqueKey)) {
      uniqueKey = `${baseKey}_${suffix++}`;
    }

    const updatedAttrs = [
      ...attributes,
      {
        id: maxId + 1,
        key: uniqueKey,
        name,
        label: name,
        display_as,
        values: Array.from(new Set((values || []).map((v) => String(v).trim()).filter(Boolean)))
      }
    ];
    setAttributes(updatedAttrs);
    setIsAddAttrModalOpen(false);

    // Reactive: Tự động cập nhật ma trận SKU ngay lập tức
    if (isMultiVariant) {
      const newCombos = generateCartesianCombinations(updatedAttrs);
      const synched = generateSkusFromCombos(
        newCombos,
        skus,
        skuPrefix || spuCode,
        '',
        0,
        updatedAttrs
      );
      setSkus(synched);
    }
  };


  /**
   * Chuẩn hóa ma trận SKU và Attribute Definitions theo đúng DTO và schema của Backend
   */
  const buildSkuPayload = () => {
    return buildReplaceSkusPayload({
      isMultiVariant,
      attributes,
      skus,
      singleSkuCode,
      singleSkuPrice,
      spuCode,
      existingProduct: currentProduct || product,
      rememberedSingleSku: singleSkuSnapshotRef.current,
    });
  };

  /**
   * Đảm bảo SPU Draft đã tồn tại trên Backend trước khi upload media.
   * Backend Catalog yêu cầu product phải tồn tại trong DB mới cấp presigned upload URL (§3.2 #15).
   */
  const ensureProductDraft = async () => {
    const activeProd = currentProduct || product;
    const existingId = activeProd?.product_id || activeProd?.id || activeProd?.productId;
    if (existingId && UUID_REGEX.test(existingId)) {
      return { productId: existingId, version: currentVersion };
    }

    if (!spuName.trim()) {
      throw new Error('Vui lòng nhập Tên sản phẩm (SPU) ở Bước 1 trước khi tải ảnh lên.');
    }

    const activeSkus = skus.filter(s => s.enabled !== false);
    const prices = (activeSkus.length > 0 ? activeSkus : skus)
      .map(s => Math.round(Number(String(s.price).replace(/\D/g, '')) || 0))
      .filter(p => p > 0);
    const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const safeBasePrice = minPrice > 0 ? minPrice : 10000;
    const priceSummary = {
      base_price: safeBasePrice,
      sale_price: minPrice > 0 ? minPrice : safeBasePrice,
      currency: 'VND'
    };

    const createRes = await sellerProductApi.createProductDraft({
      title: spuName.trim(),
      slug: generateSafeSlug(spuName),
      brand: brand.trim(),
      description: description.trim(),
      price_summary: priceSummary
    });

    const createdProduct = createRes?.data || createRes;
    const newId = createdProduct?.product_id || createdProduct?.id || createdProduct?.productId;
    let nextVersion = Number(createdProduct?.version) || 1;

    if (category && UUID_REGEX.test(category)) {
      const assignRes = await sellerProductApi.assignCategories(newId, {
        primary_category_id: category,
        secondary_category_ids: [],
        version: nextVersion
      });
      const assignData = assignRes?.data || assignRes;
      nextVersion = Number(assignData?.version) || (nextVersion + 1);
    }

    setCurrentProduct(createdProduct);
    setCurrentVersion(nextVersion);
    if (onSave) onSave();

    return { productId: newId, version: nextVersion };
  };

  const handleUploadImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (file.type && !allowedMimes.includes(file.type.toLowerCase())) {
      setFormError('Định dạng ảnh không hợp lệ. Chỉ chấp nhận JPG, PNG hoặc WebP.');
      if (imageInputRef.current) imageInputRef.current.value = '';
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setFormError('Dung lượng ảnh vượt quá giới hạn tối đa 20MB.');
      if (imageInputRef.current) imageInputRef.current.value = '';
      return;
    }
    try {
      setFormError(null);
      setUploadingImage(true);
      const { productId } = await ensureProductDraft();
      const shouldBeCover = images.length === 0 || !coverImageUrl;

      // Upload binary lên S3 qua presigned URL và hoàn tất với Backend (§3.2 #15, #16)
      const mediaResult = await sellerProductApi.uploadProductMedia(productId, file, {
        is_cover: shouldBeCover,
        scope: 'SPU'
      });

      let displayUrl = mediaResult.public_url;
      if (!displayUrl) {
        displayUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(displayUrl);
      }
      if (typeof mediaIdMapRef.current === 'function') {
        mediaIdMapRef.current = mediaIdMapRef.current();
      }
      if (mediaResult.media_id && displayUrl) {
        mediaIdMapRef.current[displayUrl] = String(mediaResult.media_id);
      }
      setImages(prev => (shouldBeCover ? [displayUrl, ...prev] : [...prev, displayUrl]));
      if (shouldBeCover) {
        setCoverImageUrl(displayUrl);
      }
      const mediaStatus = String(mediaResult?.status || 'READY').toUpperCase();
      if (mediaStatus === 'SCANNING' || mediaStatus === 'UPLOADING') {
        setNotification('Ảnh đã tải lên và đang chờ hệ thống quét an toàn (SCANNING).');
      } else if (mediaStatus === 'REJECTED') {
        setFormError('Ảnh bị hệ thống từ chối kiểm duyệt an toàn. Vui lòng chọn ảnh khác.');
      } else {
        setNotification('Tải ảnh sản phẩm thành công!');
      }
      scheduleTimer(() => setNotification(null), 2500);
    } catch (err) {
      if (isCancellation(err)) return;
      if (err?.response?.status === 401) {
        window.dispatchEvent(new Event('auth:required'));
        setFormError('Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập lại tài khoản Người bán.');
      } else {
        setFormError(getSafeErrorMessage(err, 'Không thể tải ảnh lên. Vui lòng thử lại.'));
      }
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) {
        imageInputRef.current.value = '';
      }
    }
  };

  const handleRemoveImage = async (indexToRemove) => {
    const removedUrl = images[indexToRemove];
    if (typeof mediaIdMapRef.current === 'function') {
      mediaIdMapRef.current = mediaIdMapRef.current();
    }
    const mediaId = removedUrl ? mediaIdMapRef.current[removedUrl] : null;
    const activeProd = currentProduct || product;
    const targetId = activeProd?.product_id || activeProd?.id || activeProd?.productId;

    if (targetId && UUID_REGEX.test(targetId) && mediaId) {
      try {
        await sellerProductApi.deleteMedia(targetId, mediaId);
      } catch (err) {
        console.warn('Không thể xóa media trên BE:', err);
      }
      delete mediaIdMapRef.current[removedUrl];
    }
    if (removedUrl && objectUrlsRef.current.has(removedUrl)) {
      URL.revokeObjectURL(removedUrl);
      objectUrlsRef.current.delete(removedUrl);
    }
    if (removedUrl && removedUrl === coverImageUrl) {
      setCoverImageUrl('');
      setFormError('Bạn vừa xóa ảnh bìa. Vui lòng tải lên một ảnh mới làm ảnh bìa trước khi đăng bán.');
    }
    setImages(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSaveDraft = async () => {
    setFormError(null);
    if (!spuName.trim()) {
      setFormError('Vui lòng nhập tên sản phẩm trước khi lưu nháp.');
      setStep(1);
      return;
    }

    if (!category || !UUID_REGEX.test(category)) {
      setFormError('Vui lòng chọn danh mục chính hợp lệ trước khi lưu nháp.');
      setStep(1);
      return;
    }

    const shippingDraftError = validateSkuShippingFields(skus);
    if (shippingDraftError) {
      setFormError(shippingDraftError);
      setStep(3);
      return;
    }

    try {
      setLoading(true);
      const activeProd = currentProduct || product;
      const targetId = activeProd?.product_id || activeProd?.id || activeProd?.productId;

      const { attrDefs, formattedSkus } = buildSkuPayload();

      const activePrices = formattedSkus
        .filter((s) => s.status === 'ACTIVE')
        .map((s) => Number(s.price_override) || 0)
        .filter((p) => p > 0);
      const allPrices = formattedSkus
        .map((s) => Number(s.price_override) || 0)
        .filter((p) => p > 0);
      const pickedPrices = activePrices.length > 0 ? activePrices : allPrices;
      const minPrice = pickedPrices.length > 0 ? Math.min(...pickedPrices) : 0;
      const safeBasePrice = minPrice > 0 ? minPrice : 10000;
      const priceSummary = {
        base_price: safeBasePrice,
        sale_price: minPrice > 0 ? minPrice : safeBasePrice,
        currency: 'VND'
      };

      if (targetId && UUID_REGEX.test(targetId)) {
        // Cập nhật SPU cơ bản theo DTO (§3.2 PATCH /seller/products/{id}) — giữ nguyên slug hiện có khi edit
        let ver = currentVersion;
        const updateRes = await sellerProductApi.updateProduct(targetId, {
          version: ver,
          title: spuName.trim(),
          slug: activeProd?.slug || generateSafeSlug(spuName),
          brand: brand.trim(),
          description: description.trim(),
          price_summary: priceSummary
        });
        const updateData = updateRes?.data || updateRes;
        ver = Number(updateData?.version) || (ver + 1);
        setCurrentVersion(ver);

        // Gán danh mục (§3.2 PUT /seller/products/{id}/categories) — bảo toàn danh mục phụ đã có
        if (category) {
          const existingSecondary = Array.isArray(activeProd?.categories?.secondary_category_ids)
            ? activeProd.categories.secondary_category_ids
            : Array.isArray(activeProd?.secondary_category_ids)
              ? activeProd.secondary_category_ids
              : [];
          const assignRes = await sellerProductApi.assignCategories(targetId, {
            primary_category_id: category,
            secondary_category_ids: existingSecondary.filter((id) => id !== category).slice(0, 2),
            version: ver
          });
          const assignData = assignRes?.data || assignRes;
          ver = Number(assignData?.version) || (ver + 1);
          setCurrentVersion(ver);
        }

        // Cập nhật ma trận SKU (§3.2 PUT /seller/products/{id}/skus)
        const skuRes = await sellerProductApi.replaceSkus(targetId, {
          attribute_definitions: attrDefs,
          skus: formattedSkus,
          version: ver
        });
        ver = Number(skuRes?.data?.version ?? skuRes?.version) || (ver + 1);
        setCurrentVersion(ver);
      } else {
        // Tạo mới SPU Draft theo DTO thuần túy BE (§3.2 POST /seller/products)
        const createRes = await sellerProductApi.createProductDraft({
          title: spuName.trim(),
          slug: generateSafeSlug(spuName),
          brand: brand.trim(),
          description: description.trim(),
          price_summary: priceSummary
        });

        const createdProduct = createRes?.data || createRes;
        const newId = createdProduct?.product_id || createdProduct?.id || createdProduct?.productId;
        let ver = Number(createdProduct?.version) || 1;
        if (newId) {
          if (category) {
            const assignRes = await sellerProductApi.assignCategories(newId, {
              primary_category_id: category,
              secondary_category_ids: [],
              version: ver
            });
            const assignData = assignRes?.data || assignRes;
            ver = Number(assignData?.version) || (ver + 1);
          }

          const skuRes = await sellerProductApi.replaceSkus(newId, {
            attribute_definitions: attrDefs,
            skus: formattedSkus,
            version: ver
          });
          ver = Number(skuRes?.data?.version ?? skuRes?.version) || (ver + 1);
          setCurrentProduct(createdProduct);
          setCurrentVersion(ver);
        }
      }
      setNotification('Đã lưu bản nháp thành công!');
      scheduleTimer(() => {
        if (onSave) onSave();
        onClose();
      }, 1000);
    } catch (err) {
      if (isCancellation(err)) return;
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (errCode === 'PRODUCT_VERSION_CONFLICT') {
        const activeProd = currentProduct || product;
        const targetId = activeProd?.product_id || activeProd?.id || activeProd?.productId;
        if (targetId && UUID_REGEX.test(targetId)) {
          sellerProductApi
            .getProductEditorDetail(targetId)
            .then((res) => {
              const fresh = res?.data || res;
              if (fresh) {
                setCurrentProduct(fresh);
                if (fresh.version) setCurrentVersion(Number(fresh.version));
              }
            })
            .catch(() => {});
        }
        setFormError('Phiên bản sản phẩm vừa được cập nhật ở nơi khác. Hệ thống đã đồng bộ lại phiên bản mới nhất, vui lòng bấm lưu lại.');
      } else if (err?.response?.status === 401) {
        window.dispatchEvent(new Event('auth:required'));
        setFormError('Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập lại tài khoản Người bán.');
      } else {
        setFormError(getSafeErrorMessage(err, 'Lỗi khi lưu bản nháp. Vui lòng thử lại.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePublish = async () => {
    setFormError(null);
    if (!spuName.trim()) {
      setFormError('Vui lòng nhập tên sản phẩm trước khi đăng bán.');
      setStep(1);
      return;
    }

    if (!category || !UUID_REGEX.test(category)) {
      setFormError('Vui lòng chọn danh mục chính hợp lệ cho sản phẩm trước khi đăng bán.');
      setStep(1);
      return;
    }

    if (!description || !description.trim()) {
      setDescriptionError('Vui lòng nhập mô tả sản phẩm.');
      setFormError('Vui lòng nhập mô tả chi tiết sản phẩm.');
      setStep(1);
      scheduleTimer(() => {
        const descEl = document.getElementById('product-description');
        if (descEl) {
          descEl.focus();
          descEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
      return;
    }

    if (images.length === 0 || !coverImageUrl) {
      setFormError(
        images.length === 0
          ? 'Vui lòng tải lên ít nhất một ảnh bìa sản phẩm ở Bước 1 trước khi đăng bán.'
          : 'Sản phẩm chưa có ảnh bìa hợp lệ (do ảnh bìa cũ đã bị xóa). Vui lòng tải lên một ảnh mới làm ảnh bìa ở Bước 1.'
      );
      setStep(1);
      return;
    }

    const { attrDefs, formattedSkus } = buildSkuPayload();
    const shippingError = validateSkuShippingFields(skus);
    if (shippingError) {
      setFormError(shippingError);
      setStep(3);
      return;
    }
    const activePrices = formattedSkus
      .filter((s) => s.status === 'ACTIVE')
      .map((s) => Number(s.price_override) || 0)
      .filter((p) => p > 0);
    if (activePrices.length === 0) {
      setFormError('Vui lòng nhập giá bán hợp lệ (lớn hơn 0 ₫) cho ít nhất 1 biến thể đang hoạt động.');
      setStep(isMultiVariant ? 3 : 1);
      return;
    }

    try {
      setLoading(true);
      const activeProd = currentProduct || product;
      const targetId = activeProd?.product_id || activeProd?.id || activeProd?.productId;
      const activeStatus = String(activeProd?.status || '').toUpperCase();

      if (activeStatus === 'BLOCKED' || activeStatus === 'ARCHIVED') {
        setFormError(
          activeStatus === 'BLOCKED'
            ? 'Sản phẩm đang bị khóa bởi quản trị viên nên không thể chỉnh sửa hoặc đăng bán.'
            : 'Sản phẩm đã lưu trữ nên không thể chỉnh sửa hoặc khôi phục đăng bán.'
        );
        return;
      }

      const minPrice = Math.min(...activePrices);
      const priceSummary = {
        base_price: minPrice,
        sale_price: minPrice,
        currency: 'VND'
      };

      if (targetId && UUID_REGEX.test(targetId)) {
        // Cập nhật SPU cơ bản theo DTO (PATCH /seller/products/{id}) — giữ nguyên slug hiện có khi edit
        let ver = currentVersion;
        const updateRes = await sellerProductApi.updateProduct(targetId, {
          version: ver,
          title: spuName.trim(),
          slug: activeProd?.slug || generateSafeSlug(spuName),
          brand: brand.trim(),
          description: description.trim(),
          price_summary: priceSummary
        });
        const updateData = updateRes?.data || updateRes;
        ver = Number(updateData?.version) || (ver + 1);
        setCurrentVersion(ver);

        // Gán danh mục (PUT /seller/products/{id}/categories)
        if (category) {
          const existingSecondary = Array.isArray(activeProd?.categories?.secondary_category_ids)
            ? activeProd.categories.secondary_category_ids
            : Array.isArray(activeProd?.secondary_category_ids)
            ? activeProd.secondary_category_ids
            : [];
          const assignRes = await sellerProductApi.assignCategories(targetId, {
            primary_category_id: category,
            secondary_category_ids: existingSecondary.filter((id) => id !== category).slice(0, 2),
            version: ver
          });
          const assignData = assignRes?.data || assignRes;
          ver = Number(assignData?.version) || (ver + 1);
          setCurrentVersion(ver);
        }

        // Cập nhật ma trận SKU (PUT /seller/products/{id}/skus)
        const skuRes = await sellerProductApi.replaceSkus(targetId, {
          attribute_definitions: attrDefs,
          skus: formattedSkus,
          version: ver
        });
        ver = Number(skuRes?.data?.version ?? skuRes?.version) || (ver + 1);
        setCurrentVersion(ver);

        // Chỉ gọi POST /publish khi SP chưa ACTIVE (BE từ chối 409 PRODUCT_STATE_INVALID nếu đã ACTIVE)
        if (activeStatus !== 'ACTIVE') {
          await sellerProductApi.publishProduct(targetId, ver);
        }
      } else {
        // Tạo mới SPU Draft theo DTO thuần túy BE (POST /seller/products)
        const createRes = await sellerProductApi.createProductDraft({
          title: spuName.trim(),
          slug: generateSafeSlug(spuName),
          brand: brand.trim(),
          description: description.trim(),
          price_summary: priceSummary
        });

        const createdProduct = createRes?.data || createRes;
        const newId = createdProduct?.product_id || createdProduct?.id || createdProduct?.productId;
        let ver = Number(createdProduct?.version) || 1;
        if (newId) {
          if (category) {
            const assignRes = await sellerProductApi.assignCategories(newId, {
              primary_category_id: category,
              secondary_category_ids: [],
              version: ver
            });
            const assignData = assignRes?.data || assignRes;
            ver = Number(assignData?.version) || (ver + 1);
          }

          const skuRes = await sellerProductApi.replaceSkus(newId, {
            attribute_definitions: attrDefs,
            skus: formattedSkus,
            version: ver
          });
          ver = Number(skuRes?.data?.version ?? skuRes?.version) || (ver + 1);
          setCurrentProduct(createdProduct);
          setCurrentVersion(ver);

          await sellerProductApi.publishProduct(newId, ver);
        }
      }

      setNotification(
        activeStatus === 'ACTIVE'
          ? 'Cập nhật sản phẩm đang bán thành công!'
          : 'Đăng bán sản phẩm thành công! Sản phẩm đã hiển thị công khai.'
      );
      scheduleTimer(() => {
        if (onSave) onSave();
        onClose();
      }, 1200);
    } catch (err) {
      if (isCancellation(err)) return;
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (errCode === 'PRODUCT_VERSION_CONFLICT') {
        const activeProd = currentProduct || product;
        const targetId = activeProd?.product_id || activeProd?.id || activeProd?.productId;
        if (targetId && UUID_REGEX.test(targetId)) {
          sellerProductApi
            .getProductEditorDetail(targetId)
            .then((res) => {
              const fresh = res?.data || res;
              if (fresh) {
                setCurrentProduct(fresh);
                if (fresh.version) setCurrentVersion(Number(fresh.version));
              }
            })
            .catch(() => {});
        }
        setFormError('Phiên bản sản phẩm vừa thay đổi trên hệ thống. Đã đồng bộ lại phiên bản mới nhất, vui lòng kiểm tra và bấm lưu lại.');
      } else if (err?.response?.status === 401) {
        window.dispatchEvent(new Event('auth:required'));
        setFormError('Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập lại tài khoản Người bán.');
      } else {
        setFormError(getSafeErrorMessage(err, 'Không thể đăng bán sản phẩm. Vui lòng thử lại.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const hasUnsavedChanges = useMemo(() => {
    if (!product) {
      return Boolean(spuName.trim() || brand.trim() || description.trim() || images.length > 0 || singleSkuPrice);
    }
    return (
      spuName.trim() !== (product.title || product.name || '').trim() ||
      brand.trim() !== (product.brand || '').trim() ||
      description.trim() !== (product.description || '').trim()
    );
  }, [product, spuName, brand, description, images.length, singleSkuPrice]);

  const handleRequestClose = () => {
    if (loading) return;
    if (hasUnsavedChanges) {
      setShowConfirmClose(true);
    } else {
      onClose();
    }
  };

  return {
    step,
    setStep,
    spuName,
    setSpuName,
    spuCode,
    setSpuCode,
    flattenedCategories,
    loadingCategories,
    category,
    setCategory,
    brand,
    setBrand,
    description,
    setDescription,
    descriptionError,
    setDescriptionError,
    skuPrefix,
    setSkuPrefix,
    images,
    uploadingImage,
    imageInputRef,
    isMultiVariant,
    setIsMultiVariant,
    singleSkuCode,
    setSingleSkuCode,
    singleSkuPrice,
    setSingleSkuPrice,
    attributes,
    newValueInputs,
    setNewValueInputs,
    isAddAttrModalOpen,
    setIsAddAttrModalOpen,
    showConfirmClose,
    setShowConfirmClose,
    skus,
    setSkus,
    attrLabelMap,
    generatedCombinations,
    bulkPriceInput,
    setBulkPriceInput,
    loading,
    formError,
    setFormError,
    notification,
    handleUpdateSkuCode,
    handleUpdateSkuPrice,
    handleUpdateSkuShipping,
    handleToggleSku,
    handleRegenerateSkus,
    handleFormatAllSkuCodes,
    handleApplyBulkPrice,
    handleToggleAllSkus,
    handleGoToStep,
    handleNextStep,
    handleAddValue,
    handleRemoveValue,
    handleRemoveAttribute,
    handleAddNewAttribute,
    handleUploadImage,
    handleRemoveImage,
    handleSaveDraft,
    handlePublish,
    handleRequestClose,
  };
}

export default useProductEditorForm;
