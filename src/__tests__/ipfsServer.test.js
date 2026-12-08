/**
 * @jest-environment node
 */
/* eslint-disable no-undef */
const { PassThrough } = require("stream");
const { createApp } = require("../../server/index");

const VALID_CID = "QmServerCid1234567890123456789012345678901234";

const invokeApp = (app, method, url, body = null, headers = {}) =>
  new Promise((resolve, reject) => {
    const req = new PassThrough();
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.socket = {
      removeListener: () => {},
      on: () => {},
      once: () => {},
      emit: () => {},
      destroy: () => {},
    };
    req.headers = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    );

    const resHeaders = {};
    const chunks = [];
    const res = {
      statusCode: 200,
      setHeader(name, value) {
        resHeaders[name.toLowerCase()] = value;
      },
      getHeader(name) {
        return resHeaders[name.toLowerCase()];
      },
      removeHeader(name) {
        delete resHeaders[name.toLowerCase()];
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      sendStatus(code) {
        this.statusCode = code;
        this.end();
        return this;
      },
      json(payload) {
        resHeaders["content-type"] = "application/json";
        this.end(JSON.stringify(payload));
        return this;
      },
      send(payload) {
        this.end(typeof payload === "string" ? payload : JSON.stringify(payload));
        return this;
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.from(chunk));
        const raw = Buffer.concat(chunks).toString("utf8");
        try {
          resolve({
            status: this.statusCode,
            body: JSON.parse(raw || "{}"),
            headers: resHeaders,
          });
        } catch {
          resolve({ status: this.statusCode, body: raw, headers: resHeaders });
        }
      },
    };

    app(req, res, (err) => {
      if (err) reject(err);
    });

    if (body) {
      req.push(body);
    }
    req.push(null);
  });

describe("IPFS Proxy Server", () => {
  it("trả configured=false khi thiếu credentials và không lộ secret", async () => {
    const app = createApp({ env: {}, fetchImpl: jest.fn() });

    const res = await invokeApp(app, "GET", "/api/ipfs/status");
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(false);
    expect(res.body.authMethod).toBe("none");
  });

  it("dùng PINATA_JWT trên server để pin JSON và không trả JWT về client", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ IpfsHash: VALID_CID }),
    });
    const app = createApp({
      env: { PINATA_JWT: "super-secret-jwt" },
      fetchImpl: fetchMock,
    });

    const statusRes = await invokeApp(app, "GET", "/api/ipfs/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.configured).toBe(true);
    expect(statusRes.body.authMethod).toBe("jwt");
    expect(JSON.stringify(statusRes.body)).not.toContain("super-secret-jwt");

    const jsonBody = JSON.stringify({ name: "Test Property" });
    const pinRes = await invokeApp(app, "POST", "/api/ipfs/pin-json", jsonBody, {
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(jsonBody)),
    });
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.cid).toBe(VALID_CID);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer super-secret-jwt"
    );
  });

  it("trả 503 khi pin-file được gọi nhưng chưa cấu hình Pinata", async () => {
    const app = createApp({ env: {}, fetchImpl: jest.fn() });

    const res = await invokeApp(
      app,
      "POST",
      "/api/ipfs/pin-file",
      "--boundary\r\n",
      { "Content-Type": "multipart/form-data; boundary=boundary" }
    );
    expect(res.status).toBe(503);
    expect(res.body.error).toContain("Chưa cấu hình Pinata");
  });

  const pinJson = (app, headers = {}) => {
    const body = JSON.stringify({ name: "Test Property" });
    return invokeApp(app, "POST", "/api/ipfs/pin-json", body, {
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(body)),
      ...headers,
    });
  };

  const pinataOk = () =>
    jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ IpfsHash: VALID_CID }),
    });

  it("pin-file: chuyển nguyên multipart tới Pinata và trả CID + URL gateway", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ IpfsHash: VALID_CID, PinSize: 3 }),
    });
    const app = createApp({
      env: { PINATA_JWT: "super-secret-jwt", IPFS_GATEWAY: "https://gw.example/ipfs" },
      fetchImpl: fetchMock,
    });

    const CRLF = String.fromCharCode(13, 10);
    const body = [
      "--b",
      'Content-Disposition: form-data; name="file"; filename="a.txt"',
      "Content-Type: text/plain",
      "",
      "abc",
      "--b--",
      "",
    ].join(CRLF);
    const res = await invokeApp(app, "POST", "/api/ipfs/pin-file", body, {
      "Content-Type": "multipart/form-data; boundary=b",
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      cid: VALID_CID,
      url: `https://gw.example/ipfs/${VALID_CID}`,
      size: 3,
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.pinata.cloud/pinning/pinFileToIPFS");
    expect(options.headers["Content-Type"]).toBe("multipart/form-data; boundary=b");
    expect(options.body.toString()).toBe(body);
    expect(JSON.stringify(res.body)).not.toContain("super-secret-jwt");
  });

  it("pin-file: trả 413 khi file vượt giới hạn và không gọi Pinata", async () => {
    const fetchMock = jest.fn();
    const app = createApp({
      env: { PINATA_JWT: "jwt", IPFS_MAX_FILE_SIZE_MB: "0.5" },
      fetchImpl: fetchMock,
    });

    // Giới hạn = 0.5 MB + 1 MB overhead multipart; gửi 2 MB.
    const res = await invokeApp(
      app,
      "POST",
      "/api/ipfs/pin-file",
      Buffer.alloc(2 * 1024 * 1024, 1),
      { "Content-Type": "multipart/form-data; boundary=b" }
    );

    expect(res.status).toBe(413);
    expect(res.body.error).toContain("vượt quá giới hạn");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pin-file: trả 400 khi không phải multipart", async () => {
    const app = createApp({ env: { PINATA_JWT: "jwt" }, fetchImpl: jest.fn() });
    const res = await invokeApp(app, "POST", "/api/ipfs/pin-file", "{}", {
      "Content-Type": "application/json",
    });
    expect(res.status).toBe(400);
  });

  it("pin-json: trả 502 khi Pinata không trả CID hợp lệ", async () => {
    const app = createApp({
      env: { PINATA_JWT: "jwt" },
      fetchImpl: jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ IpfsHash: "bad" }),
      }),
    });
    const body = JSON.stringify({ name: "x" });
    const res = await invokeApp(app, "POST", "/api/ipfs/pin-json", body, {
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(body)),
    });
    expect(res.status).toBe(502);
  });

  it("CORS: trả đúng origin được phép thay vì *", async () => {
    const app = createApp({ env: { PINATA_JWT: "jwt" }, fetchImpl: pinataOk() });

    const res = await invokeApp(app, "GET", "/api/ipfs/status", null, {
      Origin: "http://localhost:3000",
    });
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );
  });

  it("CORS: chặn upload từ origin lạ và không gọi Pinata", async () => {
    const fetchMock = pinataOk();
    const app = createApp({ env: { PINATA_JWT: "jwt" }, fetchImpl: fetchMock });

    const res = await pinJson(app, { Origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("CORS: IPFS_ALLOWED_ORIGINS cho phép thêm origin", async () => {
    const app = createApp({
      env: {
        PINATA_JWT: "jwt",
        IPFS_ALLOWED_ORIGINS: "https://app.example.com",
      },
      fetchImpl: pinataOk(),
    });

    const res = await pinJson(app, { Origin: "https://app.example.com" });
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(
      "https://app.example.com"
    );
  });

  it("rate limit: trả 429 khi vượt số lần upload cho phép", async () => {
    const fetchMock = pinataOk();
    const app = createApp({
      env: { PINATA_JWT: "jwt", IPFS_RATE_LIMIT_MAX: "2" },
      fetchImpl: fetchMock,
    });

    expect((await pinJson(app)).status).toBe(200);
    expect((await pinJson(app)).status).toBe(200);
    const limited = await pinJson(app);
    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rate limit: IPFS_RATE_LIMIT_MAX=0 tắt giới hạn", async () => {
    const app = createApp({
      env: { PINATA_JWT: "jwt", IPFS_RATE_LIMIT_MAX: "0" },
      fetchImpl: pinataOk(),
    });

    for (let i = 0; i < 5; i += 1) {
      expect((await pinJson(app)).status).toBe(200);
    }
  });
});
