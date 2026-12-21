import { useRef, useState } from "react";
import type { ViewToken } from "react-native";
import type { B2BProduct } from "../types";

// RN requires stable viewability callback/config for the lifetime of FlatList.
export function useVisibleProducts() {
  const [visibleIds, setVisibleIds] = useState<ReadonlySet<string>>(() => new Set());
  const onViewableItemsChanged = useRef(({viewableItems}: {viewableItems: ViewToken<B2BProduct>[]}) => {
    const next = new Set(viewableItems.map(({item}) => String(item.id)));
    setVisibleIds(previous => previous.size === next.size && [...previous].every(id => next.has(id)) ? previous : next);
  }).current;
  const viewabilityConfig = useRef({itemVisiblePercentThreshold: 10}).current;
  return {visibleIds, onViewableItemsChanged, viewabilityConfig};
}
