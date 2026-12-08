/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { ethers } from "ethers";
import RentalPanel, { loadRentalInfo } from "../components/RentalPanel";
import Card from "../components/Card";

const LANDLORD = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const TENANT = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const STRANGER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const ZERO = ethers.constants.AddressZero;
const eth = (value) => ethers.utils.parseEther(value);
const DAY = 24 * 60 * 60;
const NOW = 1_800_000_000;

const okTx = () => ({ hash: "0xabc", wait: jest.fn().mockResolvedValue({ status: 1 }) });

const createRental = () => ({
  startLease: jest.fn().mockResolvedValue(okTx()),
  payRent: jest.fn().mockResolvedValue(okTx()),
  endLease: jest.fn().mockResolvedValue(okTx()),
  cancelListing: jest.fn().mockResolvedValue(okTx()),
  claimDeposit: jest.fn().mockResolvedValue(okTx()),
});

const listedInfo = (overrides = {}) => ({
  status: 1,
  landlord: LANDLORD,
  tenant: ZERO,
  monthlyRentWei: eth("0.5"),
  depositWei: eth("1"),
  leaseMonths: 12,
  paidMonths: 0,
  startTime: 0,
  nextPaymentDue: 0,
  leaseEnd: 0,
  overdue: false,
  chainTime: NOW,
  ...overrides,
});

const activeInfo = (overrides = {}) =>
  listedInfo({
    status: 2,
    tenant: TENANT,
    paidMonths: 1,
    startTime: NOW - 10 * DAY,
    nextPaymentDue: NOW + 20 * DAY,
    leaseEnd: NOW - 10 * DAY + 12 * 30 * DAY,
    ...overrides,
  });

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

const buttonByText = (container, text) =>
  Array.from(container.querySelectorAll("button")).find((button) =>
    button.textContent.includes(text)
  );

const click = async (element) => {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

describe("RentalPanel", () => {
  let view;

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    jest.restoreAllMocks();
  });

  const renderPanel = (info, account, onChanged = jest.fn().mockResolvedValue()) => {
    const rental = createRental();
    return render(
      <RentalPanel rental={rental} tokenId={7} info={info} account={account} onChanged={onChanged} />
    ).then((result) => ({ ...result, rental, onChanged }));
  };

  it("người xem bấm thuê: trả cọc + tháng đầu và báo cho parent", async () => {
    view = await renderPanel(listedInfo(), TENANT);

    expect(view.container.textContent).toContain("0.5 ETH/tháng");
    expect(view.container.textContent).toContain("Tiền cọc: 1.0 ETH");

    await click(buttonByText(view.container, "Thuê ngay (1.5 ETH)"));

    expect(view.rental.startLease).toHaveBeenCalledWith(7, { value: eth("1.5") });
    expect(view.onChanged).toHaveBeenCalledWith(
      expect.stringContaining("Đã bắt đầu hợp đồng thuê")
    );
  });

  it("chưa kết nối ví: chỉ hiển thị gợi ý, không có nút thuê", async () => {
    view = await renderPanel(listedInfo(), "");
    expect(view.container.textContent).toContain("Kết nối ví MetaMask để thuê");
    expect(buttonByText(view.container, "Thuê ngay")).toBeUndefined();
  });

  it("chủ nhà không thuê được nhà mình, nhưng hủy được tin", async () => {
    view = await renderPanel(listedInfo(), LANDLORD);
    expect(buttonByText(view.container, "Thuê ngay")).toBeUndefined();

    await click(buttonByText(view.container, "Hủy tin cho thuê"));
    expect(view.rental.cancelListing).toHaveBeenCalledWith(7);
  });

  it("tenant trả tiền thuê kỳ tiếp theo", async () => {
    view = await renderPanel(activeInfo(), TENANT);

    expect(view.container.textContent).toContain("Đã trả: 1/12 kỳ");
    await click(buttonByText(view.container, "Trả tiền thuê kỳ 2"));
    expect(view.rental.payRent).toHaveBeenCalledWith(7, { value: eth("0.5") });
  });

  it("người ngoài không thấy nút trả tiền hay kết thúc", async () => {
    view = await renderPanel(activeInfo(), STRANGER);
    expect(view.container.querySelectorAll("button")).toHaveLength(0);
  });

  it("trả đủ nhưng chưa hết hạn: chưa cho kết thúc", async () => {
    view = await renderPanel(activeInfo({ paidMonths: 12, nextPaymentDue: 0 }), TENANT);
    expect(buttonByText(view.container, "Kết thúc hợp đồng")).toBeUndefined();
    expect(view.container.textContent).toContain("Có thể kết thúc hợp đồng sau ngày");
  });

  it("trả đủ và hết hạn: tenant kết thúc hợp đồng", async () => {
    view = await renderPanel(
      activeInfo({ paidMonths: 12, nextPaymentDue: 0, leaseEnd: NOW - DAY }),
      TENANT
    );
    await click(buttonByText(view.container, "Kết thúc hợp đồng"));
    expect(view.rental.endLease).toHaveBeenCalledWith(7);
    expect(view.onChanged).toHaveBeenCalledWith(
      expect.stringContaining("Hợp đồng đã kết thúc")
    );
  });

  it("tenant trễ hạn: cảnh báo và chủ nhà thu được cọc", async () => {
    view = await renderPanel(activeInfo({ overdue: true }), LANDLORD);

    expect(view.container.textContent).toContain("trễ hạn trả tiền quá 7 ngày");
    await click(buttonByText(view.container, "Thu tiền cọc"));
    expect(window.confirm).toHaveBeenCalled();
    expect(view.rental.claimDeposit).toHaveBeenCalledWith(7);
  });

  it("giao dịch bị từ chối: hiển thị lỗi, không báo parent", async () => {
    view = await renderPanel(listedInfo(), TENANT);
    view.rental.startLease.mockRejectedValue(
      Object.assign(new Error("rejected"), { code: 4001 })
    );

    await click(buttonByText(view.container, "Thuê ngay"));

    expect(view.container.textContent).toContain("Bạn đã từ chối giao dịch");
    expect(view.onChanged).not.toHaveBeenCalled();
  });
});

describe("loadRentalInfo", () => {
  it("trả null khi token không được niêm yết cho thuê", async () => {
    const rental = { rentals: jest.fn().mockResolvedValue({ status: 0 }) };
    expect(await loadRentalInfo(rental, 1)).toBeNull();
  });

  it("đọc trạng thái on-chain và dùng thời gian của block", async () => {
    const rental = {
      rentals: jest.fn().mockResolvedValue({
        status: 2,
        landlord: LANDLORD,
        tenant: TENANT,
        monthlyRent: eth("0.5"),
        securityDeposit: eth("1"),
        leaseMonths: ethers.BigNumber.from(12),
        paidMonths: ethers.BigNumber.from(3),
        startTime: ethers.BigNumber.from(NOW),
      }),
      nextPaymentDue: jest.fn().mockResolvedValue(ethers.BigNumber.from(NOW + 90 * DAY)),
      leaseEnd: jest.fn().mockResolvedValue(ethers.BigNumber.from(NOW + 360 * DAY)),
      isOverdue: jest.fn().mockResolvedValue(false),
      provider: { getBlock: jest.fn().mockResolvedValue({ timestamp: NOW + 5 }) },
    };

    const info = await loadRentalInfo(rental, 7);
    expect(info).toMatchObject({
      status: 2,
      tenant: TENANT,
      leaseMonths: 12,
      paidMonths: 3,
      nextPaymentDue: NOW + 90 * DAY,
      chainTime: NOW + 5,
      overdue: false,
    });
  });
});

describe("Card giá thuê", () => {
  let view;

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
  });

  it("tin thuê on-chain hiển thị ETH/tháng, tin cũ vẫn là USD/tháng", async () => {
    view = await render(
      <div>
        <Card
          property={{ id: 7, listingType: "rent", rentCurrency: "ETH", monthlyRent: "0.5" }}
          onSelect={jest.fn()}
        />
        <Card property={{ id: 8, listingType: "rent", monthlyRent: "500" }} onSelect={jest.fn()} />
      </div>
    );
    const prices = Array.from(view.container.querySelectorAll(".card h4")).map(
      (node) => node.textContent
    );
    expect(prices[0]).toBe("0.5 ETH/tháng · Cho thuê");
    expect(prices[1]).toBe("500 USD/tháng · Cho thuê");
  });
});
