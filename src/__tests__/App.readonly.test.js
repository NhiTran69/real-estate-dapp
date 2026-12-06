/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { ethers } from "ethers";
import App from "../App";
import { getReadOnlyContracts } from "../utils/readOnlyContracts";

jest.mock("../utils/readOnlyContracts", () => ({
  getReadOnlyContracts: jest.fn(),
}));

const METADATA = {
  "/metadata/1.json": {
    name: "Luxury Villa",
    price: "20",
    address: "123 Main Street",
    city: "Da Nang",
  },
  "/metadata/2.json": {
    name: "Sunrise Apartment",
    price: "15",
    address: "88 Nguyen Hue",
    city: "Ho Chi Minh City",
  },
};

const render = async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });
  // Chờ các promise tải danh sách chỉ đọc hoàn tất.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return {
    container,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

describe("App read-only mode", () => {
  const originalEthereum = window.ethereum;
  const originalFetch = global.fetch;
  let view;

  beforeEach(() => {
    delete window.ethereum;
    global.fetch = jest.fn(async (url) => {
      if (METADATA[url]) {
        return { ok: true, status: 200, json: async () => METADATA[url] };
      }
      // /api/ipfs/status và URL khác: backend không chạy.
      throw new Error("offline");
    });
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    global.fetch = originalFetch;
    if (originalEthereum !== undefined) window.ethereum = originalEthereum;
  });

  it("hiển thị danh sách bất động sản khi chưa kết nối ví", async () => {
    getReadOnlyContracts.mockResolvedValue({
      realEstate: {
        totalSupply: jest.fn().mockResolvedValue(ethers.BigNumber.from(2)),
        tokenURI: jest.fn(async (id) => `/metadata/${id}.json`),
      },
      escrow: {},
    });

    view = await render();

    const names = view.container.textContent;
    expect(names).toContain("123 Main Street");
    expect(names).toContain("88 Nguyen Hue");
    expect(names).toContain("20 ETH");
    expect(view.container.querySelectorAll(".card")).toHaveLength(2);
    // Vẫn ở trạng thái chưa kết nối ví.
    expect(
      view.container.querySelector(".navigation__connect").textContent
    ).toBe("Connect");
  });

  it("tìm kiếm hoạt động trên danh sách chỉ đọc", async () => {
    getReadOnlyContracts.mockResolvedValue({
      realEstate: {
        totalSupply: jest.fn().mockResolvedValue(ethers.BigNumber.from(2)),
        tokenURI: jest.fn(async (id) => `/metadata/${id}.json`),
      },
      escrow: {},
    });

    view = await render();

    const input = view.container.querySelector(".search-box__input");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      ).set;
      setter.call(input, "da nang");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const cards = view.container.querySelectorAll(".card");
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toContain("123 Main Street");
  });

  it("hiển thị badge trạng thái on-chain trên từng card", async () => {
    getReadOnlyContracts.mockResolvedValue({
      realEstate: {
        totalSupply: jest.fn().mockResolvedValue(ethers.BigNumber.from(2)),
        tokenURI: jest.fn(async (id) => `/metadata/${id}.json`),
      },
      escrow: {
        isListed: jest.fn(async (id) => id === 1),
        buyer: jest.fn(async () => ethers.constants.AddressZero),
        saleCompleted: jest.fn(async (id) => id === 2),
      },
      rental: null,
    });

    view = await render();

    const badges = Array.from(
      view.container.querySelectorAll(".status-badge")
    ).map((badge) => badge.textContent);
    expect(badges).toEqual(["Đang mở bán", "Đã bán"]);
  });

  it("không có RPC chỉ đọc: hiển thị danh sách rỗng, không lỗi", async () => {
    getReadOnlyContracts.mockResolvedValue(null);

    view = await render();

    expect(view.container.querySelectorAll(".card")).toHaveLength(0);
    expect(view.container.textContent).toContain("Chưa có bất động sản nào");
  });
});
