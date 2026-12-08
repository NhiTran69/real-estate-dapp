/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import DocumentForm from "../components/DocumentForm";
import {
  uploadFileToIPFS,
  uploadJSONToIPFS,
} from "../utils/ipfs";

jest.mock("../utils/ipfs", () => ({
  uploadFileToIPFS: jest.fn(),
  uploadJSONToIPFS: jest.fn(),
  isIPFSConfigured: () => true,
}));

const FILE_RESULT = {
  cid: "QmFileCid123456789012345678901234567890",
  url: "https://gateway/QmFileCid",
  size: 1234,
  type: "application/pdf",
  name: "deed.pdf",
};
const METADATA_RESULT = {
  cid: "QmMetadataCid1234567890123456789012345678",
  url: "https://gateway/QmMetadataCid",
};

const setInputValue = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  ).set;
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

const renderForm = (onDocumentAdded) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <DocumentForm tokenId={7} onDocumentAdded={onDocumentAdded} />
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

const fillAndSubmit = async (container) => {
  const fileInput = container.querySelector('input[type="file"]');
  const nameInput = container.querySelector('input[type="text"]');
  const form = container.querySelector("form");

  await act(async () => {
    setFile(fileInput, new File(["hello"], "deed.pdf", {
      type: "application/pdf",
    }));
    setInputValue(nameInput, "Sổ hồng");
  });

  await act(async () => {
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
  });
};

describe("DocumentForm", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // The failure-path test expects an error log; keep test output focused.
    jest.spyOn(console, "error").mockImplementation(() => {});
    uploadFileToIPFS.mockResolvedValue(FILE_RESULT);
    uploadJSONToIPFS.mockResolvedValue(METADATA_RESULT);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("upload IPFS đúng một lần và truyền CID (không phải File) cho Home", async () => {
    const onDocumentAdded = jest.fn().mockResolvedValue(true);
    const { container, cleanup } = renderForm(onDocumentAdded);

    await fillAndSubmit(container);

    expect(uploadFileToIPFS).toHaveBeenCalledTimes(1);
    expect(uploadJSONToIPFS).toHaveBeenCalledTimes(1);
    expect(onDocumentAdded).toHaveBeenCalledTimes(1);

    const payload = onDocumentAdded.mock.calls[0][0];
    expect(payload.fileCid).toBe(FILE_RESULT.cid);
    expect(payload.metadataCid).toBe(METADATA_RESULT.cid);
    expect(payload.name).toBe("Sổ hồng");
    expect(payload.fileCid instanceof File).toBe(false);
    expect(container.textContent).toContain("on-chain thành công");

    cleanup();
  });

  it("không báo thành công khi transaction on-chain thất bại", async () => {
    const onDocumentAdded = jest
      .fn()
      .mockRejectedValue(new Error("execution reverted"));
    const { container, cleanup } = renderForm(onDocumentAdded);

    await fillAndSubmit(container);

    expect(uploadFileToIPFS).toHaveBeenCalledTimes(1);
    expect(uploadJSONToIPFS).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("chưa được ghi nhận");
    expect(container.textContent).not.toContain("on-chain thành công");

    cleanup();
  });

  it("chỉ hiển thị thành công sau khi callback on-chain resolve", async () => {
    let resolveOnChain;
    const onDocumentAdded = jest.fn(
      () => new Promise((resolve) => {
        resolveOnChain = resolve;
      })
    );
    const { container, cleanup } = renderForm(onDocumentAdded);

    await fillAndSubmit(container);

    expect(container.textContent).not.toContain("on-chain thành công");

    await act(async () => {
      resolveOnChain(true);
      await Promise.resolve();
    });

    expect(container.textContent).toContain("on-chain thành công");
    cleanup();
  });

  it("từ chối file rỗng (0 byte) và không gọi upload IPFS", async () => {
    const onDocumentAdded = jest.fn().mockResolvedValue(true);
    const { container, cleanup } = renderForm(onDocumentAdded);
    const fileInput = container.querySelector('input[type="file"]');
    const nameInput = container.querySelector('input[type="text"]');
    const form = container.querySelector("form");

    await act(async () => {
      setFile(fileInput, new File([], "empty.pdf", { type: "application/pdf" }));
      setInputValue(nameInput, "Sổ hồng");
    });

    await act(async () => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
    });

    expect(uploadFileToIPFS).not.toHaveBeenCalled();
    expect(onDocumentAdded).not.toHaveBeenCalled();
    expect(container.textContent).toContain("File rỗng");

    cleanup();
  });
});
