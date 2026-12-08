/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import SellPage from "../components/SellPage";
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
  getMaxFileSizeBytes: () => 50 * 1024 * 1024,
}));

const ACCOUNT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const ESCROW_ADDRESS = "0xa513E6E4b8f2a923D98304ec87F64353C4D5C853";
const FILE_CID = "QmImageCid123456789012345678901234567890";
const META_CID = "QmMetaCid1234567890123456789012345678901";

const setInputValue = (input, value) => {
  const proto =
    input.tagName === "TEXTAREA"
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const setFile = (input, file) => {
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [file],
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
};

const createContracts = () => {
  const realEstate = {
    mint: jest.fn().mockResolvedValue({
      wait: jest.fn().mockResolvedValue({
        status: 1,
        events: [
          {
            event: "Transfer",
            args: { to: ACCOUNT, tokenId: { toString: () => "7" } },
          },
        ],
      }),
    }),
    getApproved: jest
      .fn()
      .mockResolvedValue("0x0000000000000000000000000000000000000000"),
    approve: jest.fn().mockResolvedValue({
      wait: jest.fn().mockResolvedValue({ status: 1 }),
    }),
  };

  const escrow = {
    address: ESCROW_ADDRESS,
    isListed: jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true),
    list: jest.fn().mockResolvedValue({
      wait: jest.fn().mockResolvedValue({ status: 1 }),
    }),
    sellerOf: jest.fn().mockResolvedValue(ACCOUNT),
    purchasePrice: jest.fn().mockResolvedValue({
      eq: () => true,
    }),
  };

  return { realEstate, escrow };
};

const renderSellPage = async (props = {}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <SellPage
        account={ACCOUNT}
        onBack={jest.fn()}
        onPropertyListed={jest.fn()}
        {...props}
      />
    );
  });
  return {
    container,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

const fillValidForm = async (container, { withImage = true } = {}) => {
  const inputs = container.querySelectorAll("input");
  const textarea = container.querySelector("textarea");
  // Order: name, city, address, price, escrowAmount, bedrooms, bathrooms, area, file
  await act(async () => {
    setInputValue(inputs[0], "Sunrise Apartment");
    setInputValue(inputs[1], "Ho Chi Minh City");
    setInputValue(inputs[2], "88 Nguyen Hue");
    setInputValue(textarea, "Nice view");
    setInputValue(inputs[3], "10");
    setInputValue(inputs[4], "2");
    setInputValue(inputs[5], "2");
    setInputValue(inputs[6], "2");
    setInputValue(inputs[7], "1200");
    if (withImage) {
      setFile(
        inputs[8],
        new File(["img"], "house.png", { type: "image/png" })
      );
    }
  });
};

describe("SellPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    isIPFSConfigured.mockReturnValue(true);
    fetchIPFSStatus.mockResolvedValue({ configured: true });
    uploadFileToIPFS.mockResolvedValue({
      cid: FILE_CID,
      url: `https://ipfs.io/ipfs/${FILE_CID}`,
      size: 3,
      type: "image/png",
      name: "house.png",
    });
    uploadJSONToIPFS.mockResolvedValue({
      cid: META_CID,
      url: `https://ipfs.io/ipfs/${META_CID}`,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("upload ảnh + metadata lên IPFS, mint NFT, approve và niêm yết thành công", async () => {
    const { realEstate, escrow } = createContracts();
    const onPropertyListed = jest.fn().mockResolvedValue();
    const { container, cleanup } = await renderSellPage({
      realEstate,
      escrow,
      onPropertyListed,
    });

    await fillValidForm(container, { withImage: true });

    await act(async () => {
      container
        .querySelector("form")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(uploadFileToIPFS).toHaveBeenCalledTimes(1);
    expect(uploadJSONToIPFS).toHaveBeenCalledTimes(1);
    expect(realEstate.mint).toHaveBeenCalledWith(`ipfs://${META_CID}`);
    expect(realEstate.approve).toHaveBeenCalledWith(ESCROW_ADDRESS, "7");
    expect(escrow.list).toHaveBeenCalledTimes(1);
    expect(onPropertyListed).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Bất động sản #7 đã được niêm yết");

    cleanup();
  });

  it("chặn submit khi tiền cọc lớn hơn giá bán", async () => {
    const { realEstate, escrow } = createContracts();
    const { container, cleanup } = await renderSellPage({ realEstate, escrow });

    await fillValidForm(container, { withImage: false });
    const inputs = container.querySelectorAll("input");
    await act(async () => {
      setInputValue(inputs[4], "15"); // escrow > price (10)
    });

    await act(async () => {
      container
        .querySelector("form")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(uploadJSONToIPFS).not.toHaveBeenCalled();
    expect(realEstate.mint).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Tiền cọc không được lớn hơn giá bán");

    cleanup();
  });

  it("hiển thị thông báo tiếp tục (không mint lặp) nếu approve/list thất bại sau khi mint", async () => {
    const { realEstate, escrow } = createContracts();
    escrow.list.mockRejectedValueOnce(new Error("User rejected transaction"));
    const { container, cleanup } = await renderSellPage({ realEstate, escrow });

    await fillValidForm(container, { withImage: false });

    await act(async () => {
      container
        .querySelector("form")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(realEstate.mint).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("NFT #7 đã mint nhưng chưa niêm yết thành công");
    expect(container.textContent).toContain("Tiếp tục đăng bán");

    cleanup();
  });

  it("khóa nút submit khi backend IPFS chưa được cấu hình", async () => {
    isIPFSConfigured.mockReturnValue(false);
    fetchIPFSStatus.mockResolvedValue({ configured: false, unreachable: false });
    const { realEstate, escrow } = createContracts();
    const { container, cleanup } = await renderSellPage({ realEstate, escrow });

    const submitBtn = container.querySelector('button[type="submit"]');
    expect(submitBtn.disabled).toBe(true);
    expect(container.textContent).toContain("Chưa cấu hình Pinata trên server");

    cleanup();
  });
});
