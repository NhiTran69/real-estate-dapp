/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { ethers } from "ethers";
import RentPage from "../components/RentPage";
import useIPFSStatus from "../utils/useIPFSStatus";
import {
  uploadFileToIPFS,
  uploadJSONToIPFS,
  fetchIPFSStatus,
  isIPFSConfigured,
} from "../utils/ipfs";

jest.mock("../utils/ipfs", () => ({
  uploadFileToIPFS: jest.fn(),
  uploadJSONToIPFS: jest.fn(),
  fetchIPFSStatus: jest.fn(),
  isIPFSConfigured: jest.fn(),
  getIPFSUrl: (cid) => (cid ? `https://ipfs.io/ipfs/${cid}` : ""),
  getIPFSUrlCandidates: (src) => (src ? [src] : []),
  getMaxFileSizeBytes: () => 50 * 1024 * 1024,
}));

const ACCOUNT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const RENTAL_ADDRESS = "0xc6e7DF5E7b4f2A278906862b61205850344D4e7d";
const META_CID = "QmRentMetaCid12345678901234567890123456789";
const ZERO = ethers.constants.AddressZero;
const eth = (value) => ethers.utils.parseEther(value);

const setInputValue = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  ).set;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const setFile = (input, file) => {
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  input.dispatchEvent(new Event("change", { bubbles: true }));
};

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

const okTx = (receipt = { status: 1 }) => ({
  hash: "0xabc",
  wait: jest.fn().mockResolvedValue(receipt),
});

const mintReceipt = () => ({
  status: 1,
  events: [
    {
      event: "Transfer",
      args: { to: ACCOUNT, tokenId: { toString: () => "9" } },
    },
  ],
});

const createContracts = () => {
  const realEstate = {
    mint: jest.fn().mockResolvedValue(okTx(mintReceipt())),
    getApproved: jest.fn().mockResolvedValue(ZERO),
    approve: jest.fn().mockResolvedValue(okTx()),
    getPropertyDocuments: jest
      .fn()
      .mockResolvedValue([[], [], [], [], [], [], [], []]),
    propertyDocumentCount: jest.fn().mockResolvedValue(ethers.constants.Zero),
  };

  // Rental giả có state: listForRent cập nhật rentals(tokenId).
  let listing = null;
  const rental = {
    address: RENTAL_ADDRESS,
    rentals: jest.fn(async () =>
      listing || {
        status: 0,
        landlord: ZERO,
        monthlyRent: ethers.constants.Zero,
      }
    ),
    listForRent: jest.fn(async (_id, rent, deposit, months) => {
      listing = { status: 1, landlord: ACCOUNT, monthlyRent: rent, deposit, months };
      return okTx();
    }),
    addPropertyDocument: jest.fn(),
  };
  return { realEstate, rental };
};

// Thứ tự input: name, city, address, monthlyRent, securityDeposit, leaseMonths, file
const fillForm = async (container, file = null) => {
  const inputs = container.querySelectorAll("input");
  await act(async () => {
    setInputValue(inputs[0], "Căn hộ Q1");
    setInputValue(inputs[1], "Ho Chi Minh City");
    setInputValue(inputs[2], "88 Nguyen Hue");
    setInputValue(inputs[3], "0.5");
    setInputValue(inputs[4], "1");
    setInputValue(inputs[5], "12");
    if (file) setFile(inputs[6], file);
  });
};

const submit = async (container) => {
  await act(async () => {
    container
      .querySelector("form")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

const renderRentPage = (contracts, props = {}) =>
  render(
    <RentPage
      realEstate={contracts.realEstate}
      rental={contracts.rental}
      account={ACCOUNT}
      onBack={jest.fn()}
      {...props}
    />
  );

describe("RentPage", () => {
  let view;

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    isIPFSConfigured.mockReturnValue(true);
    fetchIPFSStatus.mockResolvedValue({ configured: true });
    uploadJSONToIPFS.mockResolvedValue({
      cid: META_CID,
      url: `https://ipfs.io/ipfs/${META_CID}`,
    });
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    jest.restoreAllMocks();
  });

  it("upload metadata, mint, approve Rental và listForRent với đúng giá trị ETH", async () => {
    const contracts = createContracts();
    const onPropertyListed = jest.fn().mockResolvedValue();
    view = await renderRentPage(contracts, { onPropertyListed });

    await fillForm(view.container);
    await submit(view.container);

    const metadata = uploadJSONToIPFS.mock.calls[0][0];
    expect(metadata).toMatchObject({
      listingType: "rent",
      rentCurrency: "ETH",
      monthlyRent: "0.5",
      securityDeposit: "1",
      leaseMonths: 12,
    });
    expect(contracts.realEstate.mint).toHaveBeenCalledWith(`ipfs://${META_CID}`);
    expect(contracts.realEstate.approve).toHaveBeenCalledWith(RENTAL_ADDRESS, "9");
    expect(contracts.rental.listForRent).toHaveBeenCalledWith(
      "9",
      eth("0.5"),
      eth("1"),
      12
    );
    expect(view.container.textContent).toContain(
      "Bất động sản đã đăng cho thuê: #9"
    );
    expect(onPropertyListed).toHaveBeenCalled();
  });

  it("từ chối file không phải hình ảnh và không upload IPFS", async () => {
    const contracts = createContracts();
    view = await renderRentPage(contracts);

    await fillForm(
      view.container,
      new File(["%PDF"], "contract.pdf", { type: "application/pdf" })
    );
    await submit(view.container);

    expect(view.container.textContent).toContain(
      "File đã chọn không phải hình ảnh hợp lệ."
    );
    expect(uploadFileToIPFS).not.toHaveBeenCalled();
    expect(uploadJSONToIPFS).not.toHaveBeenCalled();
    expect(contracts.realEstate.mint).not.toHaveBeenCalled();
  });

  it("từ chối thời hạn thuê không hợp lệ", async () => {
    const contracts = createContracts();
    view = await renderRentPage(contracts);

    await fillForm(view.container);
    await act(async () => {
      setInputValue(view.container.querySelectorAll("input")[5], "0");
    });
    await submit(view.container);

    expect(view.container.textContent).toContain(
      "Thời hạn thuê phải là số nguyên từ 1 đến 120 tháng."
    );
    expect(contracts.realEstate.mint).not.toHaveBeenCalled();
  });

  it("listForRent thất bại sau khi mint: tiếp tục mà không mint/upload lặp", async () => {
    const contracts = createContracts();
    const realList = contracts.rental.listForRent.getMockImplementation();
    contracts.rental.listForRent
      .mockRejectedValueOnce(new Error("user rejected transaction"))
      .mockImplementation(realList);
    view = await renderRentPage(contracts);

    await fillForm(view.container);
    await submit(view.container);
    expect(view.container.textContent).toContain("NFT #9 đã mint nhưng chưa niêm yết");
    expect(view.container.textContent).toContain("Tiếp tục niêm yết cho thuê");

    await submit(view.container);

    expect(uploadJSONToIPFS).toHaveBeenCalledTimes(1);
    expect(contracts.realEstate.mint).toHaveBeenCalledTimes(1);
    expect(contracts.rental.listForRent).toHaveBeenCalledTimes(2);
    expect(view.container.textContent).toContain(
      "Bất động sản đã đăng cho thuê: #9"
    );
  });

  it("mint thất bại rồi thử lại: dùng lại metadata đã upload", async () => {
    const contracts = createContracts();
    contracts.realEstate.mint
      .mockRejectedValueOnce(new Error("user rejected transaction"))
      .mockResolvedValueOnce(okTx(mintReceipt()));
    view = await renderRentPage(contracts);

    await fillForm(view.container);
    await submit(view.container);
    expect(view.container.textContent).toContain("user rejected transaction");

    await submit(view.container);

    expect(uploadJSONToIPFS).toHaveBeenCalledTimes(1);
    expect(contracts.realEstate.mint).toHaveBeenCalledTimes(2);
    expect(contracts.rental.listForRent).toHaveBeenCalledTimes(1);
  });

  it("báo cần deploy khi chưa cấu hình contract Rental", async () => {
    const contracts = createContracts();
    view = await renderRentPage({ ...contracts, rental: null });

    expect(view.container.textContent).toContain(
      "Chưa cấu hình contract Rental"
    );
    expect(view.container.querySelector("form")).toBeNull();
  });
});

describe("useIPFSStatus", () => {
  let view;

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
  });

  function StatusProbe() {
    const status = useIPFSStatus(20);
    return (
      <span>
        {status.configured
          ? "ready"
          : status.unreachable
            ? "unreachable"
            : "loading"}
      </span>
    );
  }

  it("tự kiểm tra lại khi backend chưa sẵn sàng", async () => {
    isIPFSConfigured.mockReturnValue(false);
    fetchIPFSStatus
      .mockResolvedValueOnce({ configured: false, unreachable: true })
      .mockResolvedValue({ configured: true });

    view = await render(<StatusProbe />);
    expect(view.container.textContent).toBe("unreachable");

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    expect(view.container.textContent).toBe("ready");
    expect(fetchIPFSStatus).toHaveBeenCalledTimes(2);
  });
});
