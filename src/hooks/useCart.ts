import { useCallback, useEffect, useState } from "react";
import {
  addCartItem,
  createCartState,
  removeCartItem,
  updateCartQuantity,
  type CartState,
} from "../domain/cart";
import type { CartProductInput } from "../domain/types";

const CART_PREFIX = "lookbook-cart:v2:";

function readStoredCart(storageKey: string): CartState {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return createCartState();
    const value = JSON.parse(raw) as CartState;
    return value.version === 1 && Array.isArray(value.items) ? value : createCartState();
  } catch {
    return createCartState();
  }
}

export function useCart(slug: string) {
  const storageKey = `${CART_PREFIX}${slug}`;
  const [cart, setCart] = useState<CartState>(() => readStoredCart(storageKey));

  useEffect(() => {
    setCart(readStoredCart(storageKey));
  }, [storageKey]);

  useEffect(() => {
    window.localStorage.setItem(storageKey, JSON.stringify(cart));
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

  return { cart, add, updateQuantity, remove };
}
