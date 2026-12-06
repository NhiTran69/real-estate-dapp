/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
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
const META_CID = "QmRentMetaCid12345678901234567890123456789";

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

const mintReceipt = () => ({
  status: 1,
  events: [
    {
      event: "Transfer",
      args: { to: ACCOUNT, tokenId: { toString: () => "9" } },
    },
  ],
});

const createRealEstate = () => ({
  mint: jest.fn(),
  ownerOf: jest.fn().mockResolvedValue(ACCOUNT),
  getPropertyDocuments: jest
    .fn()
    .mockResolvedValue([[], [], [], [], [], [], [], []]),
});

// Thứ tự input: name, city, address, monthlyRent, leaseTerm, file
const fillForm = async (container, file = null) => {
  const inputs = container.querySelectorAll("input");
  await act(async () => {
    setInputValue(inputs[0], "Căn hộ Q1");
    setInputValue(inputs[1], "Ho Chi Minh City");
    setInputValue(inputs[2], "88 Nguyen Hue");
    setInputValue(inputs[3], "500");
    setInputValue(inputs[4], "12 tháng");
    if (file) setFile(inputs[5], file);
  });
};

const submit = async (container) => {
  await act(async () => {
    container
      .querySelector("form")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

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

  it("từ chối file không phải hình ảnh và không upload IPFS", async () => {
    const realEstate = createRealEstate();
    view = await render(
      <RentPage realEstate={realEstate} account={ACCOUNT} onBack={jest.fn()} />
    );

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
    expect(realEstate.mint).not.toHaveBeenCalled();
  });

  it("mint thất bại rồi thử lại: dùng lại metadata đã upload, không upload lặp", async () => {
    const realEstate = createRealEstate();
    realEstate.mint
      .mockRejectedValueOnce(new Error("user rejected transaction"))
      .mockResolvedValueOnce({
        wait: jest.fn().mockResolvedValue(mintReceipt()),
      });
    const onPropertyListed = jest.fn().mockResolvedValue();

    view = await render(
      <RentPage
        realEstate={realEstate}
        account={ACCOUNT}
        onBack={jest.fn()}
        onPropertyListed={onPropertyListed}
      />
    );

    await fillForm(view.container);
    await submit(view.container);
    expect(view.container.textContent).toContain("user rejected transaction");

    await submit(view.container);

    expect(uploadJSONToIPFS).toHaveBeenCalledTimes(1);
    expect(realEstate.mint).toHaveBeenCalledTimes(2);
    expect(realEstate.mint).toHaveBeenNthCalledWith(2, `ipfs://${META_CID}`);
    expect(view.container.textContent).toContain(
      "Bất động sản đã đăng: #9"
    );
    expect(onPropertyListed).toHaveBeenCalled();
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
