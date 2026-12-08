/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { ethers } from "ethers";
import Home from "../components/Home";
import Card from "../components/Card";

jest.mock("../utils/ipfs", () => ({
  // Hàm thường (không dùng jest.fn) vì CRA bật resetMocks trước mỗi test.
  fetchIPFSStatus: () => Promise.resolve({ configured: true }),
  isIPFSConfigured: () => true,
  getIPFSUrl: (cid) => (cid ? `https://ipfs.io/ipfs/${cid}` : ""),
  getIPFSUrlCandidates: (src) => (src ? [src] : []),
  uploadFileToIPFS: jest.fn(),
  uploadJSONToIPFS: jest.fn(),
  getMaxFileSizeBytes: () => 50 * 1024 * 1024,
}));

const SELLER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const BUYER = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const INSPECTOR = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const ESCROW_ADDRESS = "0xa513E6E4b8f2a923D98304ec87F64353C4D5C853";
const ZERO = ethers.constants.AddressZero;
const eth = (value) => ethers.utils.parseEther(value);

const SALE_PROPERTY = {
  id: 1,
  name: "Luxury Villa",
  price: "20",
  address: "123 Main Street",
  city: "Da Nang",
  bedrooms: 3,
  bathrooms: 2,
  area: 1800,
  image: "",
};

const RENT_PROPERTY = {
  id: 7,
  name: "Căn hộ cho thuê",
  price: "500",
  monthlyRent: "500",
  listingType: "rent",
  address: "88 Nguyen Hue",
  city: "Ho Chi Minh City",
  image: "",
};

const okTx = () => ({
  hash: "0xabc",
  wait: jest.fn().mockResolvedValue({ status: 1 }),
});

/**
 * Escrow giả có state: các hàm ghi (depositEarnest, approveSale, ...) cập nhật
 * state để bước kiểm tra lại on-chain trong Home đọc được kết quả mới.
 */
const createEscrow = (overrides = {}) => {
  const state = {
    listed: true,
    purchasePrice: eth("20"),
    escrowAmount: eth("10"),
    buyer: ZERO,
    inspectionPassed: false,
    buyerDeposit: ethers.constants.Zero,
    paymentCompleted: false,
    seller: SELLER,
    sellerApproved: false,
    saleCompleted: false,
    cancellationReason: 0,
    escrowDeadline: 0,
    chainNow: 1_000_000,
    ...overrides,
  };

  const escrow = {
    state,
    address: ESCROW_ADDRESS,
    isListed: jest.fn(async () => state.listed),
    purchasePrice: jest.fn(async () => state.purchasePrice),
    escrowAmount: jest.fn(async () => state.escrowAmount),
    buyer: jest.fn(async () => state.buyer),
    inspectionPassed: jest.fn(async () => state.inspectionPassed),
    buyerDeposit: jest.fn(async () => state.buyerDeposit),
    paymentCompleted: jest.fn(async () => state.paymentCompleted),
    sellerOf: jest.fn(async () => state.seller),
    inspector: jest.fn(async () => INSPECTOR),
    saleCompleted: jest.fn(async () => state.saleCompleted),
    completedBuyer: jest.fn(async () => (state.saleCompleted ? BUYER : ZERO)),
    completedSeller: jest.fn(async () => (state.saleCompleted ? SELLER : ZERO)),
    cancellationReason: jest.fn(async () => state.cancellationReason),
    approval: jest.fn(async () => state.sellerApproved),
    escrowDeadline: jest.fn(async () => ethers.BigNumber.from(state.escrowDeadline)),
    provider: {
      getBalance: jest.fn().mockResolvedValue(eth("1000")),
      getFeeData: jest.fn().mockResolvedValue({ gasPrice: ethers.BigNumber.from(1) }),
      getBlock: jest.fn(async () => ({ timestamp: state.chainNow })),
    },
    estimateGas: {
      depositEarnest: jest.fn().mockResolvedValue(ethers.BigNumber.from(100000)),
    },
    depositEarnest: jest.fn(async (_id, { value }) => {
      state.buyer = BUYER;
      state.buyerDeposit = state.buyerDeposit.add(value);
      state.paymentCompleted = state.buyerDeposit.eq(state.purchasePrice);
      return okTx();
    }),
    approveSale: jest.fn(async () => {
      state.sellerApproved = true;
      return okTx();
    }),
    updateInspectionStatus: jest.fn(async () => {
      state.inspectionPassed = true;
      return okTx();
    }),
    finalizeSale: jest.fn(async () => {
      state.saleCompleted = true;
      state.listed = false;
      return okTx();
    }),
    cancelSale: jest.fn(),
    cancelExpiredSale: jest.fn(async () => {
      state.listed = false;
      state.cancellationReason = 4;
      return okTx();
    }),
  };
  return escrow;
};

const createRealEstate = () => ({
  getPropertyDocuments: jest
    .fn()
    .mockResolvedValue([[], [], [], [], [], [], [], []]),
  ownerOf: jest.fn().mockResolvedValue(ESCROW_ADDRESS),
  propertyDocumentCount: jest.fn().mockResolvedValue(ethers.constants.Zero),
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

const renderHome = ({
  escrow,
  account,
  property = SALE_PROPERTY,
  onClose = jest.fn(),
  rental = null,
}) =>
  render(
    <Home
      properties={[property]}
      selectedProperty={property}
      onSelectProperty={jest.fn()}
      onClose={onClose}
      escrow={escrow}
      realEstate={createRealEstate()}
      rental={rental}
      account={account}
      onRefreshProperties={jest.fn().mockResolvedValue()}
    />
  );

const findButton = (container, label) =>
  Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent.trim() === label
  );

const click = async (element) => {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

describe("Home escrow flow", () => {
  let view;

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    jest.restoreAllMocks();
  });

  it("buyer mua đủ giá: gọi depositEarnest với đúng giá bán", async () => {
    const escrow = createEscrow();
    view = await renderHome({ escrow, account: BUYER });

    await click(findButton(view.container, "Buy (full price)"));

    expect(escrow.depositEarnest).toHaveBeenCalledWith(1, { value: eth("20") });
    expect(view.container.textContent).toContain("Đã thanh toán đủ giá");
  });

  it("seller thấy nút approve khi buyer đã cọc đủ mức tối thiểu", async () => {
    const escrow = createEscrow({
      buyer: BUYER,
      buyerDeposit: eth("10"),
    });
    view = await renderHome({ escrow, account: SELLER });

    await click(findButton(view.container, "Approve as seller"));

    expect(escrow.approveSale).toHaveBeenCalledWith(1);
    expect(view.container.textContent).toContain("Seller đã approve giao dịch.");
  });

  it("seller không thấy nút approve khi cọc chưa đủ mức tối thiểu", async () => {
    const escrow = createEscrow({ buyer: BUYER, buyerDeposit: eth("5") });
    view = await renderHome({ escrow, account: SELLER });

    expect(findButton(view.container, "Approve as seller")).toBeUndefined();
  });

  it("hiển thị badge vai trò, stepper và bảng bóc tách chi phí", async () => {
    const escrow = createEscrow({ buyer: BUYER, buyerDeposit: eth("10") });
    view = await renderHome({ escrow, account: BUYER });

    expect(view.container.querySelector(".role-badge").textContent).toBe("Buyer");
    const steps = view.container.querySelectorAll(".escrow-stepper__step");
    expect(steps).toHaveLength(5);
    expect(steps[1].className).toContain("--done");
    expect(steps[2].className).toContain("--current");
    const breakdown = view.container.querySelector(".cost-breakdown").textContent;
    expect(breakdown).toContain("Còn phải thanh toán");
    expect(breakdown).toContain("10.0 ETH");
  });

  it("không hiển thị nút Hủy quá hạn khi chưa tới hạn", async () => {
    const escrow = createEscrow({
      buyer: BUYER,
      buyerDeposit: eth("10"),
      escrowDeadline: 2_000_000,
    });
    view = await renderHome({ escrow, account: BUYER });

    expect(view.container.textContent).toContain("Hạn ký quỹ");
    expect(findButton(view.container, "Hủy quá hạn")).toBeUndefined();
  });

  it("buyer hủy giao dịch quá hạn kể cả khi seller đã approve", async () => {
    jest.spyOn(window, "confirm").mockReturnValue(true);
    const escrow = createEscrow({
      buyer: BUYER,
      buyerDeposit: eth("10"),
      sellerApproved: true,
      inspectionPassed: true,
      escrowDeadline: 500_000,
    });
    view = await renderHome({ escrow, account: BUYER });

    expect(view.container.textContent).toContain("đã quá hạn");
    await click(findButton(view.container, "Hủy quá hạn"));

    expect(escrow.cancelExpiredSale).toHaveBeenCalledWith(1);
    expect(view.container.textContent).toContain("Đã hủy giao dịch quá hạn");
  });

  it("inspector đánh dấu inspection đạt", async () => {
    const escrow = createEscrow({ buyer: BUYER, buyerDeposit: eth("10") });
    view = await renderHome({ escrow, account: INSPECTOR });

    await click(findButton(view.container, "Mark inspection passed"));

    expect(escrow.updateInspectionStatus).toHaveBeenCalledWith(1, true);
    expect(view.container.textContent).toContain("Inspection đã đạt.");
  });

  it("không hiển thị Finalize khi buyer mới cọc một phần (tránh revert Insufficient funds)", async () => {
    const escrow = createEscrow({
      buyer: BUYER,
      buyerDeposit: eth("10"),
      inspectionPassed: true,
      sellerApproved: true,
    });
    view = await renderHome({ escrow, account: INSPECTOR });

    expect(findButton(view.container, "Finalize sale")).toBeUndefined();
    expect(view.container.textContent).toContain(
      "Buyer chưa thanh toán đủ giá bán"
    );
  });

  it("inspector finalize khi đã thanh toán đủ, inspection đạt và seller approve", async () => {
    const escrow = createEscrow({
      buyer: BUYER,
      buyerDeposit: eth("20"),
      paymentCompleted: true,
      inspectionPassed: true,
      sellerApproved: true,
    });
    view = await renderHome({ escrow, account: INSPECTOR });

    await click(findButton(view.container, "Finalize sale"));

    expect(escrow.finalizeSale).toHaveBeenCalledWith(1);
    expect(view.container.textContent).toContain("Giao dịch đã hoàn tất");
  });
});

describe("Home quyền và bàn phím", () => {
  let view;

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    jest.restoreAllMocks();
  });

  it("inspector không thấy nút mua/đặt cọc", async () => {
    view = await renderHome({ escrow: createEscrow(), account: INSPECTOR });
    expect(findButton(view.container, "Buy (full price)")).toBeUndefined();
    expect(findButton(view.container, "Deposit")).toBeUndefined();
  });

  it("seller không thấy nút mua/đặt cọc trên tài sản của mình", async () => {
    view = await renderHome({ escrow: createEscrow(), account: SELLER });
    expect(findButton(view.container, "Buy (full price)")).toBeUndefined();
  });

  it("đóng popup chi tiết bằng phím Escape", async () => {
    const onClose = jest.fn();
    view = await renderHome({ escrow: createEscrow(), account: BUYER, onClose });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Hiển thị giá theo loại tin", () => {
  let view;

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
  });

  it("tin cho thuê hiển thị USD/tháng, không hiển thị ETH", async () => {
    const escrow = createEscrow({
      listed: false,
      seller: ZERO,
      purchasePrice: ethers.constants.Zero,
      escrowAmount: ethers.constants.Zero,
    });
    view = await renderHome({
      escrow,
      account: BUYER,
      property: RENT_PROPERTY,
    });

    const heading = view.container.querySelector(".home__overview h2");
    expect(heading.textContent).toBe("500 USD/tháng");
    expect(view.container.textContent).not.toContain("500 ETH");
    expect(view.container.textContent).toContain("Tin cho thuê");
  });

  it("Card: tin bán hiển thị ETH, tin thuê hiển thị USD/tháng kèm nhãn", async () => {
    view = await render(
      <div>
        <Card property={SALE_PROPERTY} onSelect={jest.fn()} />
        <Card property={RENT_PROPERTY} onSelect={jest.fn()} />
      </div>
    );

    const prices = Array.from(view.container.querySelectorAll(".card h4")).map(
      (node) => node.textContent
    );
    expect(prices[0]).toBe("20 ETH");
    expect(prices[1]).toBe("500 USD/tháng · Cho thuê");
  });
});

describe("Home cho thuê on-chain", () => {
  let view;
  const ONCHAIN_RENT = {
    id: 7,
    name: "Riverside Apartment",
    listingType: "rent",
    rentCurrency: "ETH",
    monthlyRent: "0.5",
    price: "0.5",
    address: "27 Bach Dang",
    image: "",
  };

  const createRental = (initial) => {
    let state = initial;
    return {
      rentals: jest.fn(async () => state),
      nextPaymentDue: jest.fn(async () => ethers.constants.Zero),
      leaseEnd: jest.fn(async () =>
        state.status === 2 ? ethers.BigNumber.from(1) : ethers.constants.Zero
      ),
      isOverdue: jest.fn(async () => false),
      provider: { getBlock: jest.fn(async () => ({ timestamp: 2 })) },
      endLease: jest.fn(async () => {
        state = { status: 0 };
        return okTx();
      }),
    };
  };

  const listing = (overrides = {}) => ({
    status: 1,
    landlord: SELLER,
    tenant: ZERO,
    monthlyRent: eth("0.5"),
    securityDeposit: eth("1"),
    leaseMonths: ethers.BigNumber.from(12),
    paidMonths: ethers.constants.Zero,
    startTime: ethers.constants.Zero,
    ...overrides,
  });

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    jest.restoreAllMocks();
  });

  const notListedEscrow = () =>
    createEscrow({
      listed: false,
      seller: ZERO,
      purchasePrice: ethers.constants.Zero,
      escrowAmount: ethers.constants.Zero,
    });

  it("hiển thị panel cho thuê với giá ETH thay cho thông báo tin USD", async () => {
    view = await renderHome({
      escrow: notListedEscrow(),
      account: BUYER,
      property: ONCHAIN_RENT,
      rental: createRental(listing()),
    });

    expect(view.container.querySelector(".home__overview h2").textContent).toBe(
      "0.5 ETH/tháng"
    );
    expect(view.container.querySelector(".rental-panel")).not.toBeNull();
    expect(view.container.textContent).toContain("Thuê ngay (1.5 ETH)");
    expect(view.container.textContent).not.toContain("giá thuê tính bằng USD");
  });

  it("kết thúc hợp đồng: panel biến mất nhưng vẫn hiện thông báo thành công", async () => {
    const rental = createRental(
      listing({
        status: 2,
        tenant: BUYER,
        paidMonths: ethers.BigNumber.from(12),
        startTime: ethers.BigNumber.from(1),
      })
    );
    view = await renderHome({
      escrow: notListedEscrow(),
      account: BUYER,
      property: ONCHAIN_RENT,
      rental,
    });

    await click(findButton(view.container, "Kết thúc hợp đồng"));

    expect(rental.endLease).toHaveBeenCalledWith(7);
    expect(view.container.querySelector(".rental-panel")).toBeNull();
    expect(view.container.textContent).toContain("Hợp đồng đã kết thúc");
  });
});
