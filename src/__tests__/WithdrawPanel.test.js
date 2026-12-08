/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { ethers } from "ethers";
import WithdrawPanel from "../components/WithdrawPanel";

const ACCOUNT = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const eth = (value) => ethers.utils.parseEther(value);

const render = async (element) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
  });
  return {
    container,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

const clickButton = async (container) => {
  await act(async () => {
    container
      .querySelector("button")
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

describe("WithdrawPanel", () => {
  let view;

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    jest.restoreAllMocks();
  });

  it("không hiển thị gì khi không có tiền chờ rút", async () => {
    const escrow = {
      pendingWithdrawals: jest.fn().mockResolvedValue(ethers.constants.Zero),
    };
    view = await render(<WithdrawPanel escrow={escrow} account={ACCOUNT} />);

    expect(view.container.innerHTML).toBe("");
    expect(escrow.pendingWithdrawals).toHaveBeenCalledWith(ACCOUNT);
  });

  it("hiển thị số tiền chờ và rút thành công", async () => {
    let pending = eth("2");
    const escrow = {
      pendingWithdrawals: jest.fn(async () => pending),
      withdraw: jest.fn(async () => {
        pending = ethers.constants.Zero;
        return { hash: "0xabc", wait: jest.fn().mockResolvedValue({ status: 1 }) };
      }),
    };
    view = await render(<WithdrawPanel escrow={escrow} account={ACCOUNT} />);

    expect(view.container.textContent).toContain("2.0 ETH đang chờ rút");

    await clickButton(view.container);

    expect(escrow.withdraw).toHaveBeenCalledTimes(1);
    expect(view.container.textContent).toContain("Đã rút 2.0 ETH về ví.");
    expect(view.container.querySelector("button")).toBeNull();
  });

  it("báo lỗi và giữ nút khi người dùng từ chối giao dịch", async () => {
    const escrow = {
      pendingWithdrawals: jest.fn().mockResolvedValue(eth("1")),
      withdraw: jest
        .fn()
        .mockRejectedValue(Object.assign(new Error("rejected"), { code: 4001 })),
    };
    view = await render(<WithdrawPanel escrow={escrow} account={ACCOUNT} />);

    await clickButton(view.container);

    expect(view.container.textContent).toContain(
      "Bạn đã từ chối giao dịch rút tiền"
    );
    expect(view.container.querySelector("button").textContent).toBe("Rút tiền");
  });

  it("đọc lại số tiền khi refreshKey thay đổi", async () => {
    const escrow = {
      pendingWithdrawals: jest
        .fn()
        .mockResolvedValueOnce(ethers.constants.Zero)
        .mockResolvedValue(eth("5")),
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<WithdrawPanel escrow={escrow} account={ACCOUNT} refreshKey={0} />);
    });
    expect(container.innerHTML).toBe("");

    await act(async () => {
      root.render(<WithdrawPanel escrow={escrow} account={ACCOUNT} refreshKey={1} />);
    });
    expect(container.textContent).toContain("5.0 ETH đang chờ rút");

    act(() => root.unmount());
    container.remove();
  });
});
