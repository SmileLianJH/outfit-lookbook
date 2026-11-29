import { useNavigate, useParams } from "react-router-dom";
import { useMemo, useState } from "react";
import { LookDeck } from "../components/LookDeck";
import { mergeEquivalentLooks } from "../domain/catalog";
import { usePublicContext } from "./PublicLayout";

export function LookbookPage() {
  const { snapshot } = usePublicContext();
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const looks = useMemo(() => mergeEquivalentLooks(snapshot.looks), [snapshot.looks]);
  const positionKey = `lookbook-position:${slug}`;
  const [initialIndex] = useState(() => {
    const value = Number(window.sessionStorage.getItem(positionKey));
    return Number.isInteger(value) && value >= 0 ? value : 0;
  });

  return (
    <main className="lookbook-page">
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
      />
    </main>
  );
}
