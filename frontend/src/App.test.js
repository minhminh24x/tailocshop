import { formatNumber } from './utils/formatNumber';
import { calculatePriceForUnit, getStockInUnit, UNIT_MULTIPLIER } from './utils/unitUtils';

describe('Frontend core formatting & multi-unit utilities', () => {
  test('formatNumber formats thousands with dot and decimals with comma', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(6000)).toBe('6.000');
    expect(formatNumber(1234.5)).toBe('1.234,5');
    expect(formatNumber(1000000.25)).toBe('1.000.000,25');
    expect(formatNumber(-5000)).toBe('-5.000');
    expect(formatNumber('not-a-number')).toBe('0');
  });

  test('multi-unit conversion & stock math matches Minecraft rules', () => {
    expect(UNIT_MULTIPLIER.PIECE).toBe(1);
    expect(UNIT_MULTIPLIER.STACK).toBe(64);
    expect(UNIT_MULTIPLIER.SHULKER).toBe(1728);
    expect(calculatePriceForUnit(10, 'PIECE', 'STACK')).toBe(640);
    expect(calculatePriceForUnit(64, 'STACK', 'PIECE')).toBe(1);
    expect(getStockInUnit(1728, 'SHULKER')).toBe(1);
    expect(getStockInUnit(127, 'STACK')).toBe(1);
  });
});
