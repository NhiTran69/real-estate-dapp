/* eslint-disable no-undef */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import DocumentList from "../components/DocumentList";
import IPFSImage from "../components/IPFSImage";
import Card from "../components/Card";

const FILE_CID = "QmFileCid1234567890123456789012345678901234";
const META_CID = "QmMetaCid1234567890123456789012345678901234";

const render = async (element) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
  });
  return {
    container,
    root,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

const fireImageError = async (img) => {
  await act(async () => {
    img.dispatchEvent(new Event("error"));
  });
};

describe("DocumentList", () => {
  let view;

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
    jest.restoreAllMocks();
  });

  it("hiển thị trạng thái rỗng", async () => {
    view = await render(<DocumentList documents={[]} />);
    expect(view.container.textContent).toContain(
      "Chưa có tài liệu nào được lưu trong smart contract."
    );
  });

  it("hiển thị thông tin tài liệu và link xem file/metadata", async () => {
    view = await render(
      <DocumentList
        documents={[
          {
            cid: FILE_CID,
            metadataCid: META_CID,
            name: "Sổ hồng",
            description: "Bản scan",
            fileType: "application/pdf",
            fileSize: 2048,
            uploadedBy: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
            uploadedAt: 1700000000,
          },
        ]}
      />
    );

    const text = view.container.textContent;
    expect(text).toContain("Tài liệu đã ghi nhận on-chain (1)");
    expect(text).toContain("Sổ hồng");
    expect(text).toContain("2.00 KB");
    expect(text).toContain("0x7099...79C8");

    const links = Array.from(view.container.querySelectorAll("a")).map((a) =>
      a.getAttribute("href")
    );
    expect(links.some((href) => href.endsWith(`/${FILE_CID}`))).toBe(true);
    expect(links.some((href) => href.endsWith(`/${META_CID}`))).toBe(true);
    // PDF không có ảnh preview.
    expect(view.container.querySelector("img")).toBeNull();
  });

  it("hiển thị preview cho tài liệu hình ảnh", async () => {
    view = await render(
      <DocumentList
        documents={[
          { cid: FILE_CID, metadataCid: META_CID, name: "Ảnh mặt tiền", fileType: "image/png" },
        ]}
      />
    );
    expect(view.container.querySelector("img.document-list__preview-img")).not.toBeNull();
  });

  it("cùng một file upload hai lần không gây trùng key React", async () => {
    const doc = { cid: FILE_CID, metadataCid: META_CID, name: "Sổ hồng" };
    view = await render(<DocumentList documents={[doc, { ...doc }]} />);

    expect(view.container.querySelectorAll(".document-list__item")).toHaveLength(2);
    const keyWarnings = console.error.mock.calls.filter((call) =>
      String(call[0]).includes("same key")
    );
    expect(keyWarnings).toHaveLength(0);
  });
});

describe("IPFSImage", () => {
  let view;

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
  });

  it("chuyển sang gateway dự phòng khi ảnh lỗi rồi hiển thị fallback", async () => {
    view = await render(
      <IPFSImage
        src={`ipfs://${FILE_CID}`}
        alt="Nhà"
        fallback={<span className="fallback">Không có ảnh</span>}
      />
    );

    const seen = new Set();
    for (let i = 0; i < 10; i += 1) {
      const img = view.container.querySelector("img");
      if (!img) break;
      expect(img.getAttribute("src")).toContain(FILE_CID);
      seen.add(img.getAttribute("src"));
      await fireImageError(img);
    }

    // Đã thử nhiều gateway khác nhau trước khi bỏ cuộc.
    expect(seen.size).toBeGreaterThan(1);
    expect(view.container.querySelector(".fallback")).not.toBeNull();
  });

  it("hiển thị fallback khi không có src", async () => {
    view = await render(
      <IPFSImage src="" alt="" fallback={<span className="fallback">-</span>} />
    );
    expect(view.container.querySelector(".fallback")).not.toBeNull();
  });
});

describe("Card", () => {
  let view;

  afterEach(() => {
    if (view) view.cleanup();
    view = null;
  });

  it("mở chi tiết bằng bàn phím (Enter và Space)", async () => {
    const onSelect = jest.fn();
    const property = { id: 1, name: "Luxury Villa", price: "20" };
    view = await render(<Card property={property} onSelect={onSelect} />);

    const card = view.container.querySelector(".card");
    expect(card.getAttribute("tabindex")).toBe("0");
    expect(card.getAttribute("role")).toBe("button");
    expect(card.getAttribute("aria-label")).toContain("Luxury Villa");

    await act(async () => {
      card.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      card.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      card.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    });

    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenCalledWith(property);
  });
});
