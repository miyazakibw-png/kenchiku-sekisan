import type { Detail } from "@shared/types";

export interface AddDetailFormState {
  subjectId: number | null;
  detailNumber: string;
  materialCategory: string;
  partNumber: number | null;
  partName: string;
  name: string;
  descriptionUpper: string;
  descriptionLower: string;
  unit: string;
  remarksUpper: string;
  remarksLower: string;
  estimateDisplay: string;
  coefficient: string;
}

export interface PickedAddDetail {
  detail: Detail;
  snapshot: AddDetailFormState;
}

export type AddDetailChoice =
  { kind: "existing"; detailId: number } | { kind: "new" };

const comparedFields = [
  "subjectId",
  "detailNumber",
  "materialCategory",
  "name",
  "descriptionUpper",
  "descriptionLower",
  "unit",
  "remarksUpper",
  "remarksLower",
  "estimateDisplay",
] as const satisfies readonly (keyof AddDetailFormState)[];

export function chooseAddDetail(
  form: AddDetailFormState,
  picked: PickedAddDetail | null,
  projectId: number,
): AddDetailChoice {
  if (
    picked === null ||
    picked.detail.scope !== "project" ||
    picked.detail.projectId !== projectId ||
    comparedFields.some((field) => form[field] !== picked.snapshot[field])
  )
    return { kind: "new" };

  return { kind: "existing", detailId: picked.detail.id };
}

const masterPickFields = [
  "subjectId",
  "detailNumber",
  "materialCategory",
  "name",
  "descriptionUpper",
  "descriptionLower",
  "unit",
  "remarksUpper",
  "remarksLower",
  "estimateDisplay",
] as const satisfies readonly (keyof Detail)[];

export function findProjectDetailForPick(
  picked: Detail,
  projectDetails: Detail[],
  projectId: number,
): Detail | null {
  return (
    projectDetails.find(
      (detail) =>
        detail.id === picked.id &&
        detail.scope === "project" &&
        detail.projectId === projectId &&
        detail.isActive &&
        masterPickFields.every((field) => detail[field] === picked[field]),
    ) ?? null
  );
}
