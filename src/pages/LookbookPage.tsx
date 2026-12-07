import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CartBubble } from "../components/CartBubble";
import { LookDeck } from "../components/LookDeck";
import { LookShareModal } from "../components/LookShareModal";
import { mergeEquivalentLooks } from "../domain/catalog";
import type { Look } from "../domain/types";
import { lookbookEnterVariants } from "../lib/motion";
import { usePublicContext } from "./PublicLayout";

export function LookbookPage() {
  const { snapshot, cart, openCart } = usePublicContext();
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const looks = useMemo(() => mergeEquivalentLooks(snapshot.looks), [snapshot.looks]);
  const [sharingLook, setSharingLook] = useState<{ look: Look; index: number } | null>(null);
  const positionKey = `lookbook-position:${slug}`;
  const [initialIndex] = useState(() => {
    const value = Number(window.sessionStorage.getItem(positionKey));
    return Number.isInteger(value) && value >= 0 ? value : 0;
  });

  const sharingProducts = useMemo(() => {
    if (!sharingLook) return [];
    const codeSet = new Set(sharingLook.look.productCodes);
    return snapshot.products.filter((product) => codeSet.has(product.code));
  }, [sharingLook, snapshot.products]);

  return (
    <motion.main
      className="lookbook-page"
      variants={reduceMotion ? undefined : lookbookEnterVariants}
      initial={reduceMotion ? false : "hidden"}
      animate="visible"
    >
      <div className="lookbook-page__intro">
        <p>{snapshot.description}</p>
        <span>{looks.length} LOOKS</span>
      </div>
      <LookDeck
        looks={looks}
        initialIndex={initialIndex}
        onOpen={(look, index) => {
          window.sessionStorage.setItem(positionKey, String(index));
          navigate(`/s/${slug}/look/${look.id}`);
        }}
        onShare={(look, index) => setSharingLook({ look, index })}
        cartSlot={<CartBubble cart={cart} onClick={openCart} inline />}
      />
      <LookShareModal
        open={Boolean(sharingLook)}
        onClose={() => setSharingLook(null)}
        slug={slug}
        brand={snapshot.brand}
        season={snapshot.season}
        logoUrl={snapshot.logoUrl}
        lookIndex={sharingLook?.index ?? 0}
        look={sharingLook?.look ?? null}
        products={sharingProducts}
      />
    </motion.main>
  );
}
