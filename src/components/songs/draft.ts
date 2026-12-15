import { PART_OPTIONS } from "../../format";
import type { PartId } from "../../types";

export interface DraftPart {
  part: PartId;
  selected: boolean;
  transferable: boolean;
  otherLabel: string;
}

export function emptyDraft(): DraftPart[] {
  return PART_OPTIONS.map((part) => ({
    part: part.id,
    selected: false,
    transferable: false,
    otherLabel: "",
  }));
}

export function selectedClaims(draft: DraftPart[]) {
  return draft
    .filter((part) => part.selected)
    .map((part) => ({
      part: part.part,
      otherLabel: part.part === "Other" ? part.otherLabel.trim() : null,
      transferable: part.transferable,
    }));
}