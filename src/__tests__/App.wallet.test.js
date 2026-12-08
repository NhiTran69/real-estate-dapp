/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import App from "../App";
import { ethers } from "ethers";

// Không gọi RPC thật trong test kết nối ví.
jest.mock("../utils/readOnlyContracts", () => ({
  getReadOnlyContracts: () => Promise.resolve(null),
}));

const USER_REJECTED = Object.assign(new Error("User rejected request"), {
  code: 4001,
});

const renderApp = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<App />);
  });
  return {
    container,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

const clickConnect = async (container) => {
  const button = container.querySelector(".navigation__connect");
  await act(async () => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("App wallet connection", () => {
  const originalEthereum = window.ethereum;

  beforeEach(() => {
    // App logs expected wallet/network failures; keep test output focused.
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (originalEthereum === undefined) {
      delete window.ethereum;
    } else {
      window.ethereum = originalEthereum;
    }
    jest.restoreAllMocks();
  });

  it("hiển thị lỗi khi chưa cài MetaMask và cho phép thử lại", async () => {
    delete window.ethereum;
    const { container, cleanup } = renderApp();

    await clickConnect(container);

    const banner = container.querySelector(".wallet-banner--error");
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain("MetaMask chưa được cài đặt");
    expect(banner.querySelector("button").textContent).toContain("Thử kết nối lại");
    cleanup();
  });

  it("hiển thị lỗi khi người dùng từ chối kết nối", async () => {
    window.ethereum = {
      request: jest.fn(({ method }) => {
        if (method === "eth_accounts") return Promise.resolve([]);
        if (method === "eth_requestAccounts") {
          return Promise.reject(USER_REJECTED);
        }
        return Promise.resolve(null);
      }),
      on: jest.fn(),
      removeListener: jest.fn(),
    };

    const { container, cleanup } = renderApp();
    await act(async () => {
      await Promise.resolve();
    });

    await clickConnect(container);

    const banner = container.querySelector(".wallet-banner--error");
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain("từ chối");
    expect(container.querySelector(".navigation__connect").disabled).toBe(false);
    cleanup();
  });

  it("hiển thị lỗi khi kết nối sai network", async () => {
    jest.spyOn(ethers.providers, "Web3Provider").mockImplementation(() => ({
      getNetwork: async () => ({ chainId: 1, name: "homestead" }),
    }));

    window.ethereum = {
      request: jest.fn(({ method }) => {
        if (method === "eth_accounts") return Promise.resolve([]);
        if (method === "eth_requestAccounts") {
          return Promise.resolve([
            "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
          ]);
        }
        return Promise.resolve(null);
      }),
      on: jest.fn(),
      removeListener: jest.fn(),
    };

    const { container, cleanup } = renderApp();
    await act(async () => {
      await Promise.resolve();
    });

    await clickConnect(container);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const banner = container.querySelector(".wallet-banner--error");
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain("chưa được hỗ trợ");
    cleanup();
  });

  it("đăng ký và gỡ accountsChanged đúng một lần", async () => {
    const on = jest.fn();
    const removeListener = jest.fn();
    window.ethereum = {
      request: jest.fn().mockResolvedValue([]),
      on,
      removeListener,
    };

    const { cleanup } = renderApp();
    await act(async () => {
      await Promise.resolve();
    });

    const accountsHandlerCalls = on.mock.calls.filter(
      ([event]) => event === "accountsChanged"
    );
    expect(accountsHandlerCalls).toHaveLength(1);
    const handler = accountsHandlerCalls[0][1];

    cleanup();

    expect(removeListener).toHaveBeenCalledWith("accountsChanged", handler);
    expect(removeListener).toHaveBeenCalledWith("chainChanged", expect.any(Function));
  });
});
