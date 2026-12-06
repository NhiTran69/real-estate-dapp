const http = require("http");
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

const DEFAULT_MAX_FILE_SIZE_MB = 50;
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024; // 1 MB for multipart headers/boundaries
// Origin được phép gọi API từ trình duyệt (dev server của CRA).
const DEFAULT_ALLOWED_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000";
// Số request upload (pin-file + pin-json) tối đa mỗi IP trong một cửa sổ thời gian.
const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000;

const isValidCid = (cid) =>
  typeof cid === "string" &&
  cid.length >= 20 &&
  !/\s/.test(cid) &&
  /^[a-zA-Z0-9]+$/.test(cid);

const getServerConfig = (env = process.env) => {
  const pinataJwt = (env.PINATA_JWT || "").trim();
  const pinataApiKey = (env.PINATA_API_KEY || "").trim();
  const pinataSecretKey = (env.PINATA_SECRET_KEY || "").trim();

  let authMethod = "none";
  if (pinataJwt) {
    authMethod = "jwt";
  } else if (pinataApiKey && pinataSecretKey) {
    authMethod = "api_key";
  }

  const maxFileSizeMb = Number(env.IPFS_MAX_FILE_SIZE_MB) || DEFAULT_MAX_FILE_SIZE_MB;

  const allowedOrigins = (env.IPFS_ALLOWED_ORIGINS || DEFAULT_ALLOWED_ORIGINS)
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const rateLimitMax = Number(env.IPFS_RATE_LIMIT_MAX);
  const rateLimitWindowMs = Number(env.IPFS_RATE_LIMIT_WINDOW_MS);

  return {
    allowedOrigins,
    rateLimitMax:
      Number.isFinite(rateLimitMax) && rateLimitMax >= 0
        ? rateLimitMax
        : DEFAULT_RATE_LIMIT_MAX,
    rateLimitWindowMs:
      rateLimitWindowMs > 0 ? rateLimitWindowMs : DEFAULT_RATE_LIMIT_WINDOW_MS,
    configured: authMethod !== "none",
    authMethod,
    pinataJwt,
    pinataApiKey,
    pinataSecretKey,
    pinataApiUrl: (env.PINATA_API_URL || "https://api.pinata.cloud").replace(/\/+$/, ""),
    pinFileEndpoint: env.PINATA_PIN_FILE_ENDPOINT || "/pinning/pinFileToIPFS",
    pinJsonEndpoint: env.PINATA_PIN_JSON_ENDPOINT || "/pinning/pinJSONToIPFS",
    gateway: (env.IPFS_GATEWAY || env.REACT_APP_IPFS_GATEWAY || "https://ipfs.io/ipfs").replace(
      /\/+$/,
      ""
    ),
    maxFileSizeBytes: maxFileSizeMb * 1024 * 1024,
  };
};

const buildPinataAuthHeaders = (config) => {
  if (config.authMethod === "jwt") {
    return {
      Authorization: `Bearer ${config.pinataJwt}`,
    };
  }
  if (config.authMethod === "api_key") {
    return {
      pinata_api_key: config.pinataApiKey,
      pinata_secret_api_key: config.pinataSecretKey,
    };
  }
  return null;
};

const parsePinataResponse = async (response) => {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
};

const extractPinataError = (body, fallback) => {
  if (!body) return fallback;
  if (typeof body.error === "string") return body.error;
  if (body.error && typeof body.error.message === "string") return body.error.message;
  if (typeof body.error === "object" && body.error.details) return String(body.error.details);
  if (typeof body.message === "string") return body.message;
  if (typeof body.raw === "string") return body.raw.slice(0, 200);
  return fallback;
};

const readRawBody = (req, maxBytes) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on("data", (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        const err = new Error("Kích thước file vượt quá giới hạn cho phép.");
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (!aborted) {
        resolve(Buffer.concat(chunks));
      }
    });

    req.on("error", (err) => {
      if (!aborted) {
        reject(err);
      }
    });
  });

function createApp({ env = process.env, fetchImpl = fetch } = {}) {
  const app = express();
  const startupConfig = getServerConfig(env);
  const uploadCounters = new Map(); // ip -> { count, resetAt }

  // CORS: chỉ cho phép origin trong IPFS_ALLOWED_ORIGINS ("*" = mọi origin).
  // Request không có header Origin (curl, proxy của CRA) không bị ảnh hưởng.
  app.use((req, res, next) => {
    const origin = (req.headers.origin || "").replace(/\/+$/, "");
    const allowAll = startupConfig.allowedOrigins.includes("*");
    const originAllowed =
      !origin || allowAll || startupConfig.allowedOrigins.includes(origin);

    if (origin && originAllowed) {
      res.setHeader("Access-Control-Allow-Origin", allowAll ? "*" : origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }

    if (!originAllowed && req.method !== "GET") {
      return res.status(403).json({
        error: `Origin ${origin} không được phép gọi IPFS server. Thêm vào IPFS_ALLOWED_ORIGINS nếu cần.`,
      });
    }
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    return next();
  });

  // Giới hạn tần suất upload theo IP để tránh lạm dụng quota Pinata.
  // IPFS_RATE_LIMIT_MAX=0 để tắt.
  const uploadRateLimit = (req, res, next) => {
    const { rateLimitMax, rateLimitWindowMs } = startupConfig;
    if (!rateLimitMax) return next();

    // Không tin X-Forwarded-For (client tự đặt được để né giới hạn).
    const ip = req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    let entry = uploadCounters.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + rateLimitWindowMs };
      uploadCounters.set(ip, entry);
    }
    entry.count += 1;

    if (entry.count > rateLimitMax) {
      res.setHeader(
        "Retry-After",
        String(Math.ceil((entry.resetAt - now) / 1000))
      );
      return res.status(429).json({
        error: "Quá nhiều yêu cầu upload. Vui lòng thử lại sau ít phút.",
      });
    }
    return next();
  };
  app.use("/api/ipfs/pin-file", uploadRateLimit);
  app.use("/api/ipfs/pin-json", uploadRateLimit);

  app.get("/api/ipfs/status", (req, res) => {
    const config = getServerConfig(env);
    res.json({
      configured: config.configured,
      provider: "pinata",
      authMethod: config.authMethod,
      gateway: config.gateway,
      maxFileSizeBytes: config.maxFileSizeBytes,
    });
  });

  app.post("/api/ipfs/pin-file", async (req, res) => {
    const config = getServerConfig(env);
    const authHeaders = buildPinataAuthHeaders(config);

    if (!authHeaders) {
      return res.status(503).json({
        error:
          "Chưa cấu hình Pinata trên server. Vui lòng thiết lập PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env.",
      });
    }

    const contentType = req.headers["content-type"] || "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
      return res.status(400).json({
        error: "Yêu cầu phải sử dụng multipart/form-data với trường file.",
      });
    }

    let rawBody;
    try {
      rawBody = await readRawBody(
        req,
        config.maxFileSizeBytes + MULTIPART_OVERHEAD_BYTES
      );
    } catch (error) {
      return res.status(error.statusCode || 400).json({
        error: error.message || "Không thể đọc dữ liệu file upload.",
      });
    }

    if (!rawBody || rawBody.length === 0) {
      return res.status(400).json({ error: "Dữ liệu file trống." });
    }

    let pinataResponse;
    try {
      pinataResponse = await fetchImpl(
        `${config.pinataApiUrl}${config.pinFileEndpoint}`,
        {
          method: "POST",
          headers: {
            ...authHeaders,
            "Content-Type": contentType,
          },
          body: rawBody,
        }
      );
    } catch (error) {
      return res.status(502).json({
        error: `Không thể kết nối đến Pinata: ${error.message}`,
      });
    }

    const body = await parsePinataResponse(pinataResponse);
    if (!pinataResponse.ok) {
      return res.status(pinataResponse.status).json({
        error: extractPinataError(
          body,
          pinataResponse.statusText || "Pinata từ chối upload file."
        ),
      });
    }

    const cid = body.IpfsHash || body.cid;
    if (!isValidCid(cid)) {
      return res.status(502).json({
        error: "Pinata không trả về CID hợp lệ khi upload file.",
      });
    }

    return res.json({
      cid,
      url: `${config.gateway}/${cid}`,
      size: Number(body.PinSize || 0),
    });
  });

  app.post("/api/ipfs/pin-json", express.json({ limit: "2mb" }), async (req, res) => {
    const config = getServerConfig(env);
    const authHeaders = buildPinataAuthHeaders(config);

    if (!authHeaders) {
      return res.status(503).json({
        error:
          "Chưa cấu hình Pinata trên server. Vui lòng thiết lập PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env.",
      });
    }

    const metadata = req.body;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      return res.status(400).json({ error: "Metadata JSON không hợp lệ." });
    }

    let pinataResponse;
    try {
      pinataResponse = await fetchImpl(
        `${config.pinataApiUrl}${config.pinJsonEndpoint}`,
        {
          method: "POST",
          headers: {
            ...authHeaders,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(metadata),
        }
      );
    } catch (error) {
      return res.status(502).json({
        error: `Không thể kết nối đến Pinata: ${error.message}`,
      });
    }

    const body = await parsePinataResponse(pinataResponse);
    if (!pinataResponse.ok) {
      return res.status(pinataResponse.status).json({
        error: extractPinataError(
          body,
          pinataResponse.statusText || "Pinata từ chối upload metadata."
        ),
      });
    }

    const cid = body.IpfsHash || body.cid;
    if (!isValidCid(cid)) {
      return res.status(502).json({
        error: "Pinata không trả về CID hợp lệ khi upload metadata.",
      });
    }

    return res.json({
      cid,
      url: `${config.gateway}/${cid}`,
    });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.IPFS_SERVER_PORT || process.env.PORT || 4000);
  const app = createApp();
  const server = http.createServer(app);
  server.listen(port, () => {
    const cfg = getServerConfig(process.env);
    console.log(
      `[IPFS Server] Listening on http://localhost:${port} (configured=${cfg.configured}, auth=${cfg.authMethod})`
    );
  });
}

module.exports = {
  createApp,
  getServerConfig,
  isValidCid,
};
