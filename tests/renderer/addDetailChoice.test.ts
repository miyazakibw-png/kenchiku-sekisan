import { describe, expect, it } from "vitest";
import type { Detail } from "@shared/types";
import {
  chooseAddDetail,
  findProjectDetailForPick,
  type AddDetailFormState,
  type PickedAddDetail,
} from "../../src/renderer/src/features/aggregate/addDetailChoice";

const form: AddDetailFormState = {
  subjectId: 5,
  detailNumber: "12.00",
  materialCategory: "仕上",
  partNumber: null,
  partName: "",
  name: "胴縁",
  descriptionUpper: "上摘要",
  descriptionLower: "下摘要",
  unit: "m",
  remarksUpper: "上備考",
  remarksLower: "下備考",
  estimateDisplay: "ﾄﾞｳﾌﾞﾁ",
  coefficient: "1",
};

const projectDetail: Detail = {
  id: 40,
  subjectId: 5,
  detailNumber: 12,
  materialCategory: "仕上",
  partNumber: null,
  partName: "",
  name: "胴縁",
  descriptionUpper: "上摘要",
  descriptionLower: "下摘要",
  unit: "m",
  remarksUpper: "上備考",
  remarksLower: "下備考",
  estimateDisplay: "",
  displayOrder: 0,
  isActive: true,
  scope: "project",
  projectId: 9,
  sourceDetailId: null,
};

const picked: PickedAddDetail = {
  detail: projectDetail,
  snapshot: form,
};

describe("chooseAddDetail", () => {
  it("unchanged project detail uses its existing ID", () => {
    expect(chooseAddDetail(form, picked, 9)).toEqual({
      kind: "existing",
      detailId: projectDetail.id,
    });
  });

  it("changed detail contents require a new project detail", () => {
    expect(chooseAddDetail({ ...form, name: "別の明細" }, picked, 9)).toEqual({
      kind: "new",
    });
  });

  it("a basic detail is copied into the project master", () => {
    expect(
      chooseAddDetail(
        form,
        {
          ...picked,
          detail: { ...projectDetail, scope: "basic", projectId: null },
        },
        9,
      ),
    ).toEqual({ kind: "new" });
  });

  it("manual input without a master pick creates a new project detail", () => {
    expect(chooseAddDetail(form, null, 9)).toEqual({ kind: "new" });
  });

  it("part and coefficient overrides do not change the picked detail choice", () => {
    expect(
      chooseAddDetail(
        { ...form, partNumber: 17, partName: "壁", coefficient: "0.5" },
        picked,
        9,
      ),
    ).toEqual({ kind: "existing", detailId: projectDetail.id });
  });
});

const masterPicked: Detail = {
  ...projectDetail,
  estimateDisplay: "ﾄﾞｳﾌﾞﾁ",
};

describe("findProjectDetailForPick", () => {
  it("returns a matching active project detail", () => {
    expect(findProjectDetailForPick(masterPicked, [masterPicked], 9)).toEqual(
      masterPicked,
    );
  });

  it("does not return a fallback row with ID zero", () => {
    const fallback: Detail = {
      ...masterPicked,
      id: 0,
      scope: "basic",
      projectId: null,
    };
    expect(findProjectDetailForPick(fallback, [], 9)).toBeNull();
  });

  it("does not return a same-ID row with different content", () => {
    expect(
      findProjectDetailForPick(
        masterPicked,
        [{ ...masterPicked, name: "別の名称" }],
        9,
      ),
    ).toBeNull();
  });

  it("does not return a row from another project or the basic master", () => {
    expect(
      findProjectDetailForPick(
        masterPicked,
        [{ ...masterPicked, projectId: 10 }],
        9,
      ),
    ).toBeNull();
    expect(
      findProjectDetailForPick(
        masterPicked,
        [{ ...masterPicked, scope: "basic", projectId: null }],
        9,
      ),
    ).toBeNull();
  });

  it("does not return an inactive project detail", () => {
    expect(
      findProjectDetailForPick(
        masterPicked,
        [{ ...masterPicked, isActive: false }],
        9,
      ),
    ).toBeNull();
  });
});
