// File: frontend/src/store/cartStore.js
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import toast from 'react-hot-toast';
import { UNIT_MULTIPLIER, calculatePriceForUnit } from '../utils/unitUtils.js';

const calculateTotals = (items) => {
  const subtotal = items.reduce((sum, entry) => {
    const basePrice = parseFloat(entry.itemData?.basePriceCoin) || parseFloat(entry.itemData?.priceCoin) || 0;
    const baseUnit = entry.itemData?.baseUnit || 'PIECE';
    const entryUnit = entry.unit || baseUnit;
    const pricePerUnit = calculatePriceForUnit(basePrice, baseUnit, entryUnit);
    return sum + entry.quantity * pricePerUnit;
  }, 0);

  const totalItems = items.reduce((sum, entry) => sum + entry.quantity, 0);
  return {
    subtotal: Math.round((subtotal + Number.EPSILON) * 100) / 100,
    totalItems,
  };
};

/**
 * Compute PIECEs already reserved by OTHER unit rows for the same itemId in the cart
 */
const getOtherUnitsPiecesInCart = (items, itemId, excludeUnit) => {
  return items.reduce((sum, entry) => {
    if (entry.itemData.id === itemId && entry.unit !== excludeUnit) {
      return sum + entry.quantity * (UNIT_MULTIPLIER[entry.unit] || 1);
    }
    return sum;
  }, 0);
};

const upsertItem = (items, itemToAdd, quantity, unit) => {
  const resolvedUnit = unit || itemToAdd.baseUnit || itemToAdd.allowedUnits?.[0] || 'PIECE';
  const unitMultiplier = UNIT_MULTIPLIER[resolvedUnit] || 1;
  const stockPieces = itemToAdd.stockQuantity || 0;

  const piecesUsedByOtherUnits = getOtherUnitsPiecesInCart(items, itemToAdd.id, resolvedUnit);
  const remainingPieces = Math.max(0, stockPieces - piecesUsedByOtherUnits);
  const maxAllowedInUnit = Math.floor(remainingPieces / unitMultiplier);

  if (maxAllowedInUnit <= 0) {
    toast.error(`Không đủ tồn kho cho đơn vị ${resolvedUnit}.`);
    return items;
  }

  const existingIndex = items.findIndex(
    (entry) => entry.itemData.id === itemToAdd.id && entry.unit === resolvedUnit
  );

  if (existingIndex > -1) {
    const newItems = [...items];
    const requestedQty = newItems[existingIndex].quantity + quantity;

    if (requestedQty > maxAllowedInUnit) {
      toast.error(`Chỉ có thể thêm tối đa ${maxAllowedInUnit} ${resolvedUnit}.`);
      newItems[existingIndex] = { ...newItems[existingIndex], quantity: maxAllowedInUnit };
    } else {
      newItems[existingIndex] = { ...newItems[existingIndex], quantity: requestedQty };
      toast.success(`Đã cập nhật số lượng ${resolvedUnit} trong giỏ!`);
    }
    return newItems;
  }

  const safeQty = Math.min(Math.max(1, quantity), maxAllowedInUnit);
  if (quantity > maxAllowedInUnit) {
    toast.error(`Chỉ có thể thêm tối đa ${maxAllowedInUnit} ${resolvedUnit}.`);
  } else {
    toast.success(`Đã thêm ${safeQty} ${resolvedUnit} vào giỏ!`);
  }
  return [...items, { itemData: itemToAdd, quantity: safeQty, unit: resolvedUnit }];
};

export const useCartStore = create(
  persist(
    (set) => ({
      items: [],
      subtotal: 0,
      totalItems: 0,

      addItem: (itemData, quantity = 1, unit) =>
        set((state) => {
          const updatedItems = upsertItem(state.items, itemData, quantity, unit);
          return { ...calculateTotals(updatedItems), items: updatedItems };
        }),

      removeItem: (itemId, unit) =>
        set((state) => {
          const updatedItems = state.items.filter(
            (entry) => !(entry.itemData.id === itemId && entry.unit === unit)
          );
          return { ...calculateTotals(updatedItems), items: updatedItems };
        }),

      updateItemQuantity: (itemId, unit, newQuantity) =>
        set((state) => {
          if (newQuantity <= 0) {
            const updatedItems = state.items.filter(
              (entry) => !(entry.itemData.id === itemId && entry.unit === unit)
            );
            return { ...calculateTotals(updatedItems), items: updatedItems };
          }

          const itemEntry = state.items.find(
            (e) => e.itemData.id === itemId && e.unit === unit
          );
          if (!itemEntry) return state;

          const stockPieces = itemEntry.itemData.stockQuantity || 0;
          const unitMultiplier = UNIT_MULTIPLIER[unit] || 1;
          const otherPieces = getOtherUnitsPiecesInCart(state.items, itemId, unit);
          const maxAllowedInUnit = Math.floor(Math.max(0, stockPieces - otherPieces) / unitMultiplier);

          let finalQuantity = newQuantity;
          if (newQuantity > maxAllowedInUnit) {
            toast.error(`Tồn kho chỉ còn tối đa ${maxAllowedInUnit} ${unit}.`);
            finalQuantity = maxAllowedInUnit;
          }

          if (finalQuantity <= 0) {
            const updatedItems = state.items.filter(
              (entry) => !(entry.itemData.id === itemId && entry.unit === unit)
            );
            return { ...calculateTotals(updatedItems), items: updatedItems };
          }

          const updatedItems = state.items.map((entry) =>
            entry.itemData.id === itemId && entry.unit === unit
              ? { ...entry, quantity: finalQuantity }
              : entry
          );

          return { ...calculateTotals(updatedItems), items: updatedItems };
        }),

      clearCart: () => set({ items: [], subtotal: 0, totalItems: 0 }),
    }),
    {
      name: 'tailocshop-cart-storage',
      storage: createJSONStorage(() => sessionStorage),
      // Safe rehydration without TDZ reference to useCartStore during synchronous hydration
      onRehydrateStorage: () => (state) => {
        if (state?.items) {
          const validItems = state.items.filter((e) => e?.itemData?.id && e.quantity > 0);
          const totals = calculateTotals(validItems);
          state.items = validItems;
          state.subtotal = totals.subtotal;
          state.totalItems = totals.totalItems;
        }
      },
    }
  )
);
