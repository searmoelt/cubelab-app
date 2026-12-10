import { useEffect, useState } from "react";
import type { SolveRecord } from "@/types/solve";
import { buildPairCards } from "@/lib/f2lCase";
import type { PairCard } from "@/lib/f2lCase";

/** Pair cards of a solve verified against the cube state. Null until computed (or when there is no solve). */
export function usePairCards(record: SolveRecord | undefined): PairCard[] | null {
  const [state, setState] = useState<{ record: SolveRecord; cards: PairCard[] } | null>(null);
  useEffect(() => {
    if (!record) return;
    let active = true;
    buildPairCards(record)
      .then((cards) => { if (active) setState({ record, cards }); })
      .catch(() => { if (active) setState({ record, cards: [] }); });
    return () => { active = false; };
  }, [record]);
  return record && state?.record === record ? state.cards : null;
}
