export interface ModernCart {
  items: Array<{ sku: string; amount: number }>;
}

export interface LegacyCart {
  legacyItems: Array<{ code: string; cents: number }>;
}

export function priceModernCart(cart: ModernCart): number {
  return cart.items.reduce((sum, item) => sum + item.amount, 0);
}

export function priceLegacyCart(cart: LegacyCart): number {
  return cart.legacyItems.reduce((sum, item) => sum + item.cents, 0);
}
