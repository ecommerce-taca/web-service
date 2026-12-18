import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import { X, CheckCircle2, AlertCircle, ArrowLeft, ArrowRight } from 'lucide-react';
import ConfirmDialog from '../../../components/common/ConfirmDialog';

import { useProductEditorForm } from './editor/hooks/useProductEditorForm';
import { generateSkusFromCombos } from './editor/utils/skuGenerator';
import BasicInfoStep from './editor/steps/BasicInfoStep';
import AttributesStep from './editor/steps/AttributesStep';
import SkuMatrixStep from './editor/steps/SkuMatrixStep';
import ShippingStep from './editor/steps/ShippingStep';
import AddAttributeModal from './editor/components/AddAttributeModal';

/**
 * Inner Form: Presentational container nhận state & handlers từ useProductEditorForm.
 * Được mount với key duy nhất để khởi tạo state sạch mỗi lần mở modal.
 */
function ProductEditorForm({ product, onClose, onSave }) {
  const {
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
    singleSkuStock,
    setSingleSkuStock,
    attributes,
    newValueInputs,
    setNewValueInputs,
    isAddAttrModalOpen,
    setIsAddAttrModalOpen,
    showConfirmClose,
    setShowConfirmClose,
    skus,
    setSkus,
    generatedCombinations,
    bulkPriceInput,
    setBulkPriceInput,
    bulkStockInput,
    setBulkStockInput,
    loading,
    formError,
    setFormError,
    notification,
    handleUpdateSkuCode,
    handleUpdateSkuPrice,
    handleUpdateSkuStock,
    handleToggleSku,
    handleRegenerateSkus,
    handleFormatAllSkuCodes,
    handleApplyBulkPrice,
    handleApplyBulkStock,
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
  } = useProductEditorForm({ product, onClose, onSave });

  return (
    <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[920px] max-h-[90vh] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-8 py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50">
        <div>
          <h2 className="text-[20px] font-bold text-slate-900 tracking-tight uppercase">
            {product ? 'CHỈNH SỬA SẢN PHẨM' : 'THÊM SẢN PHẨM MỚI'}
          </h2>
          <p className="text-[12px] text-slate-500 mt-0.5">
            Thiết lập thông tin, phân loại biến thể và giá bán sản phẩm
          </p>
        </div>
        <button
          type="button"
          onClick={handleRequestClose}
          aria-label="Đóng"
          className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* 4 Steps bar */}
      <div className="px-8 py-3 bg-white border-b border-slate-100 flex items-center justify-between text-[12px] font-semibold text-slate-500">
        {[
          { num: 1, title: 'Thông tin cơ bản' },
          { num: 2, title: 'Phân loại hàng' },
          { num: 3, title: 'Bảng giá biến thể' },
          { num: 4, title: 'Xác nhận & Đăng bán' }
        ].map(s => (
          <button
            key={s.num}
            type="button"
            onClick={() => handleGoToStep(s.num)}
            className={`pb-1 flex items-center gap-1.5 cursor-pointer ${
              step === s.num ? 'text-[#4F46E5] border-b-2 border-[#4F46E5]' : 'hover:text-slate-700'
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] ${
              step === s.num ? 'bg-[#4F46E5] text-white font-bold' : 'bg-slate-100'
            }`}>
              {s.num}
            </span>
            <span>{s.title}</span>
          </button>
        ))}
      </div>

      {/* Body Steps */}
      <div className="p-8 overflow-y-auto space-y-8 text-[13px] flex-1">
        {formError && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-[13px] font-medium flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
            <button
              type="button"
              onClick={() => setFormError(null)}
              aria-label="Đóng thông báo lỗi"
              className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {step === 1 && (
          <BasicInfoStep
            spuName={spuName}
            setSpuName={setSpuName}
            category={category}
            setCategory={setCategory}
            categories={flattenedCategories}
            loadingCategories={loadingCategories}
            brand={brand}
            setBrand={setBrand}
            spuCode={spuCode}
            setSpuCode={setSpuCode}
            description={description}
            setDescription={setDescription}
            descriptionError={descriptionError}
            setDescriptionError={setDescriptionError}
            images={images}
            uploadingImage={uploadingImage}
            imageInputRef={imageInputRef}
            onUploadImage={handleUploadImage}
            onRemoveImage={handleRemoveImage}
            isMultiVariant={isMultiVariant}
            setIsMultiVariant={(multi) => {
              setIsMultiVariant(multi);
              if (!multi) {
                setSkus([
                  {
                    id: 'sku-single',
                    code: singleSkuCode || `${spuCode}-DEFAULT`,
                    name: 'Tiêu chuẩn',
                    price: singleSkuPrice,
                    stock: Number(singleSkuStock) || 0,
                    enabled: true,
                    attributes: {}
                  }
                ]);
              } else {
                const synched = generateSkusFromCombos(generatedCombinations, skus, skuPrefix || spuCode);
                setSkus(synched);
              }
            }}
            skuPrefix={skuPrefix}
            setSkuPrefix={setSkuPrefix}
            singleSkuCode={singleSkuCode}
            setSingleSkuCode={setSingleSkuCode}
            singleSkuPrice={singleSkuPrice}
            setSingleSkuPrice={setSingleSkuPrice}
            singleSkuStock={singleSkuStock}
            setSingleSkuStock={setSingleSkuStock}
          />
        )}

        {step === 2 && (
          <AttributesStep
            attributes={attributes}
            newValueInputs={newValueInputs}
            setNewValueInputs={setNewValueInputs}
            onAddValue={handleAddValue}
            onRemoveValue={handleRemoveValue}
            onRemoveAttribute={handleRemoveAttribute}
            onOpenAddAttrModal={() => setIsAddAttrModalOpen(true)}
            onAddAttribute={handleAddNewAttribute}
            combosCount={generatedCombinations.length}
            combinations={generatedCombinations}
          />
        )}

        {step === 3 && (
          <SkuMatrixStep
            skus={skus}
            skuPrefix={skuPrefix}
            bulkPriceInput={bulkPriceInput}
            setBulkPriceInput={setBulkPriceInput}
            bulkStockInput={bulkStockInput}
            setBulkStockInput={setBulkStockInput}
            onApplyBulkPrice={handleApplyBulkPrice}
            onApplyBulkStock={handleApplyBulkStock}
            onToggleAllSkus={handleToggleAllSkus}
            onRegenerateSkus={handleRegenerateSkus}
            onFormatAllSkuCodes={handleFormatAllSkuCodes}
            combosCount={generatedCombinations.length}
            onUpdateSkuCode={handleUpdateSkuCode}
            onUpdateSkuPrice={handleUpdateSkuPrice}
            onUpdateSkuStock={handleUpdateSkuStock}
            onToggleSku={handleToggleSku}
          />
        )}

        {step === 4 && <ShippingStep />}

        {notification && (
          <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-[#4F46E5] font-semibold text-center animate-in fade-in flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#4F46E5]" aria-hidden="true" />
            <span>{notification}</span>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="px-8 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
        <button
          type="button"
          disabled={loading}
          onClick={handleSaveDraft}
          className="px-5 py-2.5 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-lg font-semibold text-[13px] transition-colors cursor-pointer disabled:opacity-50"
        >
          Lưu bản nháp
        </button>
        <div className="flex items-center gap-3">
          {step > 1 && (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="px-4 py-2 text-slate-600 hover:text-slate-900 text-[13px] font-semibold cursor-pointer inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Quay lại</span>
            </button>
          )}
          {step < 4 ? (
            <button
              type="button"
              onClick={handleNextStep}
              className="px-6 py-2.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-[13px] shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <span>Tiếp theo</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={handlePublish}
              className="px-6 py-2.5 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-[13px] shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Đang xử lý...' : 'Đăng bán ngay'}
            </button>
          )}
        </div>
      </div>

      {/* Overlay / Add SKU attribute Modal */}
      <AddAttributeModal
        isOpen={isAddAttrModalOpen}
        onClose={() => setIsAddAttrModalOpen(false)}
        onAddAttribute={handleAddNewAttribute}
      />

      <ConfirmDialog
        isOpen={showConfirmClose}
        title="Rời khỏi trình chỉnh sửa sản phẩm?"
        message="Bạn có thay đổi chưa được lưu nháp hoặc đăng bán. Bạn có chắc muốn đóng mà không lưu?"
        confirmText="Đóng không lưu"
        cancelText="Tiếp tục chỉnh sửa"
        confirmVariant="danger"
        onCancel={() => setShowConfirmClose(false)}
        onConfirm={() => {
          setShowConfirmClose(false);
          onClose();
        }}
      />
    </div>
  );
}

ProductEditorForm.propTypes = {
  product: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func,
};

/**
 * Outer Modal Wrapper: Kiểm tra isOpen và mount form với key để reset state sạch sẽ.
 */
export default function ProductEditorModal({ isOpen, product = null, onClose, onSave }) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={product ? 'Chỉnh sửa sản phẩm' : 'Thêm sản phẩm mới'}
      width="max-w-5xl"
      hideHeader
      hideCloseButton
    >
      <div className="-m-4">
        <ProductEditorForm
          key={product ? (product.product_id || product.id || product.productId) : 'new-product'}
          product={product}
          onClose={onClose}
          onSave={onSave}
        />
      </div>
    </Modal>
  );
}

ProductEditorModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  product: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func,
};
