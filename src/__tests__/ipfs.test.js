/* eslint-disable no-undef */
import {
  uploadFileToIPFS,
  uploadJSONToIPFS,
  fetchJSONFromIPFS,
  fetchIPFSStatus,
  getIPFSUrl,
  isIPFSConfigured,
  __clearIPFSUploadCache,
  __setIPFSStatusForTest,
} from "../utils/ipfs";

const VALID_FILE_CID = "QmFileCid1234567890123456789012345678901234567890";
const VALID_META_CID = "QmMetadataCid1234567890123456789012345678901234567";

const response = ({ body, ok = true, status = 200, statusText = "OK" }) => ({
  ok,
  status,
  statusText,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
  json: async () => body,
});

describe("IPFS utility", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    __clearIPFSUploadCache();
    global.fetch = jest.fn();
    __setIPFSStatusForTest({
      configured: true,
      gateway: "https://ipfs.io/ipfs",
      maxFileSizeBytes: 50 * 1024 * 1024,
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("fetchIPFSStatus đọc trạng thái cấu hình từ backend", async () => {
    __clearIPFSUploadCache();
    global.fetch.mockResolvedValueOnce(
      response({
        body: {
          configured: true,
          provider: "pinata",
          authMethod: "jwt",
          gateway: "https://ipfs.io/ipfs",
          maxFileSizeBytes: 52428800,
        },
      })
    );

    const status = await fetchIPFSStatus();
    expect(status.configured).toBe(true);
    expect(isIPFSConfigured()).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith("/api/ipfs/status");
  });

  it("fetchIPFSStatus trả configured=false khi backend không kết nối được", async () => {
    __clearIPFSUploadCache();
    global.fetch.mockRejectedValueOnce(new Error("Network error"));

    const status = await fetchIPFSStatus();
    expect(status.configured).toBe(false);
    expect(status.unreachable).toBe(true);
    expect(isIPFSConfigured()).toBe(false);
  });

  it("fetchIPFSStatus kiểm tra lại sau khi backend lỗi, nhưng cache khi đã sẵn sàng", async () => {
    __clearIPFSUploadCache();
    global.fetch
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(response({ body: { configured: true } }));

    expect((await fetchIPFSStatus()).unreachable).toBe(true);
    expect((await fetchIPFSStatus()).configured).toBe(true);
    expect(await fetchIPFSStatus()).toMatchObject({ configured: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("từ chối file rỗng (0 byte), không gọi mạng", async () => {
    await expect(
      uploadFileToIPFS(new File([], "empty.pdf", { type: "application/pdf" }))
    ).rejects.toThrow("File rỗng");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("trả CID hợp lệ và cache file upload trùng (không gửi secret header)", async () => {
    global.fetch.mockResolvedValue(
      response({ body: { cid: VALID_FILE_CID, size: 5 } })
    );
    const file = new File(["hello"], "deed.pdf", {
      type: "application/pdf",
      lastModified: 123,
    });

    const first = await uploadFileToIPFS(file);
    const second = await uploadFileToIPFS(file);

    expect(first.cid).toBe(VALID_FILE_CID);
    expect(second.cid).toBe(VALID_FILE_CID);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0]).toBe("/api/ipfs/pin-file");
    expect(global.fetch.mock.calls[0][1].headers).toBeUndefined();
    expect(first.url).toBe(`https://ipfs.io/ipfs/${VALID_FILE_CID}`);
  });

  it("không báo thành công khi response thiếu CID", async () => {
    global.fetch.mockResolvedValue(response({ body: { size: 5 } }));

    await expect(
      uploadFileToIPFS(new File(["x"], "a.pdf", { type: "application/pdf" }))
    ).rejects.toThrow("không trả về CID hợp lệ");
  });

  it("báo lỗi khi backend/Pinata trả HTTP error", async () => {
    global.fetch.mockResolvedValue(
      response({
        body: { error: "Invalid API key" },
        ok: false,
        status: 401,
        statusText: "Unauthorized",
      })
    );

    await expect(
      uploadFileToIPFS(new File(["x"], "a.pdf", { type: "application/pdf" }))
    ).rejects.toThrow("401");
  });

  it("upload metadata, cache JSON giống nhau và trả CID", async () => {
    global.fetch.mockResolvedValue(
      response({ body: { cid: VALID_META_CID } })
    );
    const metadata = { name: "Nhà", price: "10" };

    const first = await uploadJSONToIPFS(metadata);
    const second = await uploadJSONToIPFS({ ...metadata });

    expect(first.cid).toBe(VALID_META_CID);
    expect(second.cid).toBe(VALID_META_CID);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0]).toBe("/api/ipfs/pin-json");
  });

  it("đọc JSON từ CID qua gateway", async () => {
    global.fetch.mockResolvedValue(
      response({ body: { name: "Nhà", image: "ipfs://abc" } })
    );

    const data = await fetchJSONFromIPFS(`ipfs://${VALID_META_CID}`);

    expect(data.name).toBe("Nhà");
    expect(global.fetch.mock.calls[0][0]).toBe(
      `https://ipfs.io/ipfs/${VALID_META_CID}`
    );
  });

  it("getIPFSUrl xử lý ipfs://, https:// và giá trị rỗng", () => {
    expect(getIPFSUrl(`ipfs://${VALID_META_CID}`)).toBe(
      `https://ipfs.io/ipfs/${VALID_META_CID}`
    );
    expect(getIPFSUrl("https://example.com/a.json")).toBe(
      "https://example.com/a.json"
    );
    expect(getIPFSUrl("/metadata/1.json")).toBe("/metadata/1.json");
    expect(getIPFSUrl("")).toBe("");
  });
});
