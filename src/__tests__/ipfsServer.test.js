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
          resolve({ status: this.statusCode, body: JSON.parse(raw || "{}") });
        } catch {
          resolve({ status: this.statusCode, body: raw });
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
});
