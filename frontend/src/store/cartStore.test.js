import { useCartStore } from './cartStore';

describe('cartStore multi-unit & stock protection', () => {
  beforeEach(() => {
    useCartStore.getState().clearCart();
  });

  const sampleItem = {
    id: 'item-1',
    name: 'Diamond',
    baseUnit: 'PIECE',
    allowedUnits: ['PIECE', 'STACK'],
    basePriceCoin: 10,
    stockQuantity: 70, // 1 STACK (64) + 6 PIECEs remaining
  };

  test('never adds a 0-quantity ghost item when item is out of stock for chosen unit', () => {
    const lowStockItem = { ...sampleItem, stockQuantity: 10 };
    useCartStore.getState().addItem(lowStockItem, 1, 'STACK');
    expect(useCartStore.getState().items).toHaveLength(0);
    expect(useCartStore.getState().totalItems).toBe(0);
  });

  test('enforces cross-unit PIECE stock cap across STACK and PIECE rows of the same item', () => {
    useCartStore.getState().addItem(sampleItem, 1, 'STACK'); // uses 64 of 70 pieces
    useCartStore.getState().addItem(sampleItem, 20, 'PIECE'); // only 6 pieces remain!

    const items = useCartStore.getState().items;
    expect(items).toHaveLength(2);
    const stackRow = items.find((i) => i.unit === 'STACK');
    const pieceRow = items.find((i) => i.unit === 'PIECE');
    expect(stackRow.quantity).toBe(1);
    expect(pieceRow.quantity).toBe(6);
    expect(useCartStore.getState().subtotal).toBe(700); // 640 + 60
  });
});
