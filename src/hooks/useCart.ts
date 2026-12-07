import { useCallback, useEffect, useState } from "react";
import {
  addCartItem,
  createCartState,
  removeCartItem,
  updateCartQuantity,
  type CartState,
} from "../domain/cart";
import type { CartProductInput } from "../domain/types";

const CART_PREFIX = "lookbook-cart:v3:";
const LEGACY_CART_PREFIX = "lookbook-cart:v2:";

function purgeLegacyLocalStorageCarts() {
  try {
    const keysToRemove: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(LEGACY_CART_PREFIX)) keysToRemove.push(key);
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}

function readStoredCart(storageKey: string): CartState {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return createCartState();
    const value = JSON.parse(raw) as CartState;
    return value.version === 1 && Array.isArray(value.items) ? value : createCartState();
  } catch {
    return createCartState();
  }
}

export function useCart(slug: string, snapshotVersion = 0) {
  const storageKey = `${CART_PREFIX}${slug}:v${snapshotVersion}`;
  const [cart, setCart] = useState<CartState>(() => readStoredCart(storageKey));

  useEffect(() => {
    purgeLegacyLocalStorageCarts();
    setCart(readStoredCart(storageKey));
  }, [storageKey]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(cart));
    } catch {
      // Ignore storage quota/privacy mode errors.
    }
  }, [cart, storageKey]);

  const add = useCallback((product: CartProductInput, quantity: number) => {
    setCart((current) => addCartItem(current, product, quantity));
  }, []);

  const updateQuantity = useCallback((itemId: string, quantity: number) => {
    setCart((current) => updateCartQuantity(current, itemId, quantity));
  }, []);

  const remove = useCallback((itemId: string) => {
    setCart((current) => removeCartItem(current, itemId));
  }, []);

  const clear = useCallback(() => {
    setCart(createCartState());
  }, []);

  return { cart, add, updateQuantity, remove, clear };
}
