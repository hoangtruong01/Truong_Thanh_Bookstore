import { InventoryTransactionType } from '../../common/enums';

/**
 * DI-04: phiếu kho chỉ làm đổi TỒN THEO KHO (WarehouseStock), không đổi TỒN TỔNG
 * (Inventory.currentStock / Product.stock). Do warehouses.service ghi khi chuyển kho:
 *  - TRANSFER_OUT / TRANSFER_IN
 *  - DAMAGE `TRF-...-VAR`   (hao hụt khi nhận chuyển kho)
 *  - ADJUSTMENT `TRF-...-CANCEL` (trả lại kho nguồn khi hủy phiếu đang vận chuyển)
 *
 * Báo cáo nhập-xuất-tồn và đối soát sổ kho với tồn tổng phải loại các dòng này,
 * nếu không chênh lệch giả sẽ xuất hiện mỗi khi có chuyển kho.
 * Giữ predicate (JS) và bộ lọc Mongo cùng một chỗ để hai nơi luôn khớp nhau.
 */
const TRANSFER_CODE_PREFIX = 'TRF-';

export function affectsTotalStock(tx: {
  type?: string;
  reference?: string;
}): boolean {
  if (
    tx.type === InventoryTransactionType.TRANSFER_IN ||
    tx.type === InventoryTransactionType.TRANSFER_OUT
  )
    return false;
  const ref = typeof tx.reference === 'string' ? tx.reference : '';
  if (tx.type === InventoryTransactionType.DAMAGE && ref.endsWith('-VAR'))
    return false;
  if (
    tx.type === InventoryTransactionType.ADJUSTMENT &&
    ref.startsWith(TRANSFER_CODE_PREFIX) &&
    ref.endsWith('-CANCEL')
  )
    return false;
  return true;
}

/** Điều kiện `$nor` cho $match: loại đúng các dòng mà affectsTotalStock trả false. */
export const WAREHOUSE_ONLY_LEDGER_NOR: Record<string, unknown>[] = [
  {
    type: {
      $in: [
        InventoryTransactionType.TRANSFER_IN,
        InventoryTransactionType.TRANSFER_OUT,
      ],
    },
  },
  { type: InventoryTransactionType.DAMAGE, reference: { $regex: /-VAR$/ } },
  {
    type: InventoryTransactionType.ADJUSTMENT,
    reference: { $regex: /^TRF-.*-CANCEL$/ },
  },
];
