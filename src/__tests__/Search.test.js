/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import Search from "../components/Search";
import { applyPropertyFilters, DEFAULT_FILTERS } from "../utils/propertyFilters";

const render = (ui) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

describe("Search", () => {
  it("hiển thị nút X và xóa nội dung ngay khi bấm", () => {
    const onChange = jest.fn();
    const { container, cleanup } = render(
      <Search value="Da Nang" onChange={onChange} />
    );

    const clearButton = container.querySelector(".search-box__clear");
    expect(clearButton).not.toBeNull();
    expect(clearButton.textContent).toContain("×");

    act(() => {
      clearButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith("");
    cleanup();
  });

  it("không hiển thị nút X khi ô tìm kiếm rỗng", () => {
    const { container, cleanup } = render(<Search value="" onChange={jest.fn()} />);
    expect(container.querySelector(".search-box__clear")).toBeNull();
    cleanup();
  });

  it("không hiển thị bộ lọc khi không truyền filters", () => {
    const { container, cleanup } = render(<Search value="" onChange={jest.fn()} />);
    expect(container.querySelectorAll("select")).toHaveLength(0);
    cleanup();
  });

  it("đổi bộ lọc Loại/Trạng thái/Sắp xếp gọi onFiltersChange với giá trị mới", () => {
    const onFiltersChange = jest.fn();
    const { container, cleanup } = render(
      <Search
        value=""
        onChange={jest.fn()}
        filters={DEFAULT_FILTERS}
        onFiltersChange={onFiltersChange}
      />
    );

    const selects = container.querySelectorAll("select");
    expect(selects).toHaveLength(3);
    const change = (select, value) =>
      act(() => {
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });

    change(container.querySelector('select[name="type"]'), "rent");
    expect(onFiltersChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, type: "rent" });
    change(container.querySelector('select[name="status"]'), "sold");
    expect(onFiltersChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, status: "sold" });
    change(container.querySelector('select[name="sort"]'), "price_desc");
    expect(onFiltersChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, sort: "price_desc" });
    cleanup();
  });
});

describe("applyPropertyFilters", () => {
  const properties = [
    { id: 1, name: "Villa", city: "Da Nang", price: "20", listingStatus: "listed" },
    { id: 2, name: "Loft", city: "Ha Noi", price: "15", listingStatus: "in_escrow" },
    { id: 3, name: "House", city: "Hue", price: "30", listingStatus: "sold" },
    {
      id: 4,
      name: "Studio",
      city: "Da Nang",
      listingType: "rent",
      monthlyRent: "0.5",
      listingStatus: "rent_listed",
    },
    { id: 5, name: "Flat", city: "Hue", listingType: "rent", price: "800", listingStatus: "rent_active" },
    { id: 6, name: "Draft", city: "Hue", price: "" },
  ];
  const ids = (list) => list.map((p) => p.id);

  it("lọc theo từ khóa", () => {
    expect(ids(applyPropertyFilters(properties, "da nang"))).toEqual([1, 4]);
  });

  it("lọc theo loại Mua / Thuê", () => {
    expect(ids(applyPropertyFilters(properties, "", { type: "buy" }))).toEqual([1, 2, 3, 6]);
    expect(ids(applyPropertyFilters(properties, "", { type: "rent" }))).toEqual([4, 5]);
  });

  it("lọc theo nhóm trạng thái", () => {
    expect(ids(applyPropertyFilters(properties, "", { status: "available" }))).toEqual([1, 4]);
    expect(ids(applyPropertyFilters(properties, "", { status: "in_progress" }))).toEqual([2, 5]);
    expect(ids(applyPropertyFilters(properties, "", { status: "sold" }))).toEqual([3]);
  });

  it("sắp xếp theo giá, tin không có giá nằm cuối", () => {
    const filters = { type: "buy", sort: "price_asc" };
    expect(ids(applyPropertyFilters(properties, "", filters))).toEqual([2, 1, 3, 6]);
    expect(
      ids(applyPropertyFilters(properties, "", { ...filters, sort: "price_desc" }))
    ).toEqual([3, 1, 2, 6]);
  });
});
