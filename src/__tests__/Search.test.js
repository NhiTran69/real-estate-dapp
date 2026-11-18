/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import Search from "../components/Search";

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
});
