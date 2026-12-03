import type { ItemCategory } from "@/domain/permissions";

/** Display labels, in the order the category picker shows them. */
export const CATEGORY_LABELS: Record<ItemCategory, string> = {
  TOY: "Toy",
  BOOK: "Book",
  GAME: "Game",
  OTHER: "Other",
};
