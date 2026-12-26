import { itemIcon } from '../itemIcon';

describe('itemIcon', () => {
  it('gives different items in one category different icons', () => {
    expect(itemIcon('Laptop', 'electronics')).toBe('💻');
    expect(itemIcon('Headphones', 'electronics')).toBe('🎧');
    expect(itemIcon('Water bottle', 'other')).toBe('💧');
  });

  it('matches the accessory before the device it belongs to', () => {
    expect(itemIcon('Laptop charger', 'electronics')).toBe('🔌');
    expect(itemIcon('Phone charger', 'electronics')).toBe('🔌');
  });

  it('matches whole words, so "Keyboard" is not a key', () => {
    expect(itemIcon('Keyboard', 'electronics')).toBe('🔌');
  });

  it('falls back to the category for anything it does not know', () => {
    expect(itemIcon('Office badge', 'documents')).toBe('📄');
    expect(itemIcon('Neck pillow', 'other')).toBe('🎒');
  });
});
