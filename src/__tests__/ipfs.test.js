/* eslint-disable no-undef */
import {
  uploadFileToIPFS,
  uploadJSONToIPFS,
  fetchJSONFromIPFS,
  getIPFSUrl,
  isIPFSConfigured,
  __clearIPFSUploadCache,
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
    process.env.REACT_APP_PINATA_API_KEY = "test-key";
    process.env.REACT_APP_PINATA_SECRET_KEY = "test-secret";
    process.env.REACT_APP_IPFS_GATEWAY = "https://ipfs.io/ipfs";
    delete process.env.REACT_APP_PINATA_API_URL;
    delete process.env.REACT_APP_PINATA_PIN_FILE_ENDPOINT;
    delete process.env.REACT_APP_PINATA_PIN_JSON_ENDPOINT;
  });

  afterEach(() => {
    delete process.env.REACT_APP_PINATA_API_KEY;
    delete process.env.REACT_APP_PINATA_SECRET_KEY;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("khóa upload khi thiếu API key, không gọi mạng", async () => {
    delete process.env.REACT_APP_PINATA_API_KEY;
    delete process.env.REACT_APP_PINATA_SECRET_KEY;

    expect(isIPFSConfigured()).toBe(false);
    await expect(
      uploadFileToIPFS(new File(["x"], "a.pdf", { type: "application/pdf" }))
    ).rejects.toThrow("Chưa cấu hình Pinata API Key");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("trả CID hợp lệ và cache file upload trùng", async () => {
    global.fetch.mockResolvedValue(
      response({ body: { IpfsHash: VALID_FILE_CID, PinSize: 5 } })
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
    expect(first.url).toBe(`https://ipfs.io/ipfs/${VALID_FILE_CID}`);
  });

  it("không báo thành công khi response thiếu CID", async () => {
    global.fetch.mockResolvedValue(response({ body: { PinSize: 5 } }));

    await expect(
      uploadFileToIPFS(new File(["x"], "a.pdf", { type: "application/pdf" }))
    ).rejects.toThrow("không trả về CID hợp lệ");
  });

  it("báo lỗi khi Pinata trả HTTP error", async () => {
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
      response({ body: { IpfsHash: VALID_META_CID } })
    );
    const metadata = { name: "Nhà", price: "10" };

    const first = await uploadJSONToIPFS(metadata);
    const second = await uploadJSONToIPFS({ ...metadata });

    expect(first.cid).toBe(VALID_META_CID);
    expect(second.cid).toBe(VALID_META_CID);
    expect(global.fetch).toHaveBeenCalledTimes(1);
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
