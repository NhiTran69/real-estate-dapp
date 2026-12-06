/**
 * IPFS Utility Service cho dự án Real Estate DApp
 * - Upload file / metadata JSON thông qua backend proxy (/api/ipfs/*)
 * - Không lưu hoặc đọc Pinata API key / secret key trên frontend bundle
 * - Chỉ trả về kết quả khi server/Pinata trả về CID hợp lệ
 * - Có cache trong phiên để tránh upload lặp cùng một file/metadata
 */

const IPFS_BACKEND_URL = (process.env.REACT_APP_IPFS_BACKEND_URL || "").replace(
  /\/+$/,
  ""
);
const DEFAULT_IPFS_GATEWAY =
  process.env.REACT_APP_IPFS_GATEWAY || "https://ipfs.io/ipfs";
const FALLBACK_IPFS_GATEWAY = "https://gateway.pinata.cloud/ipfs";
const DEFAULT_MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

// Cache theo phiên để tránh upload trùng lặp không cần thiết.
const fileUploadCache = new Map();
const jsonUploadCache = new Map();

let cachedStatus = null;
let statusPromise = null;

const getApiUrl = (path) => `${IPFS_BACKEND_URL}${path}`;

const getActiveGateway = () =>
  (cachedStatus && cachedStatus.gateway) || DEFAULT_IPFS_GATEWAY;

const isValidCid = (cid) =>
  typeof cid === "string" &&
  cid.length >= 20 &&
  !/\s/.test(cid) &&
  /^[a-zA-Z0-9]+$/.test(cid);

const parseResponseBody = async (response) => {
  const text = await response.text();
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch (error) {
    return { raw: text };
  }
};

const readErrorFromResponse = (body, fallback) => {
  if (!body) return fallback;
  if (typeof body.error === "string") return body.error;
  if (body.error && typeof body.error.message === "string") {
    return body.error.message;
  }
  if (typeof body.message === "string") return body.message;
  if (typeof body.raw === "string") return body.raw.slice(0, 200);
  return fallback;
};

const assertCid = (cid, label) => {
  if (!isValidCid(cid)) {
    throw new Error(
      `${label} không trả về CID hợp lệ. Không thể coi là upload thành công.`
    );
  }
  return cid;
};

/**
 * Kiểm tra trạng thái cấu hình IPFS từ backend (/api/ipfs/status).
 * @param {{force?: boolean}} options
 * @returns {Promise<{configured: boolean, gateway?: string, maxFileSizeBytes?: number, unreachable?: boolean, error?: string}>}
 */
export const fetchIPFSStatus = async ({ force = false } = {}) => {
  // Chỉ dùng cache khi backend đã sẵn sàng. Trạng thái lỗi/chưa cấu hình
  // luôn được kiểm tra lại, để không phải reload trang sau khi bật backend.
  if (cachedStatus?.configured && !force) {
    return cachedStatus;
  }
  if (statusPromise && !force) {
    return statusPromise;
  }

  statusPromise = (async () => {
    try {
      const response = await fetch(getApiUrl("/api/ipfs/status"));
      const body = await parseResponseBody(response);
      if (!response.ok) {
        cachedStatus = {
          configured: false,
          unreachable: false,
          error: readErrorFromResponse(
            body,
            `Không thể kiểm tra cấu hình IPFS (${response.status}).`
          ),
        };
        return cachedStatus;
      }

      cachedStatus = {
        configured: Boolean(body.configured),
        provider: body.provider || "pinata",
        authMethod: body.authMethod || "none",
        gateway: body.gateway || DEFAULT_IPFS_GATEWAY,
        maxFileSizeBytes:
          Number(body.maxFileSizeBytes) || DEFAULT_MAX_FILE_SIZE_BYTES,
        unreachable: false,
      };
      return cachedStatus;
    } catch (error) {
      cachedStatus = {
        configured: false,
        unreachable: true,
        error: `Không thể kết nối đến backend IPFS server: ${error.message}`,
      };
      return cachedStatus;
    } finally {
      statusPromise = null;
    }
  })();

  return statusPromise;
};

/**
 * Kiểm tra cấu hình IPFS/Pinata đã sẵn sàng chưa (dựa trên trạng thái server).
 * @returns {boolean}
 */
export const isIPFSConfigured = () => Boolean(cachedStatus?.configured);

export const getMaxFileSizeBytes = () =>
  cachedStatus?.maxFileSizeBytes || DEFAULT_MAX_FILE_SIZE_BYTES;

/**
 * Upload một file lên IPFS qua backend proxy.
 * @param {File} file - File từ input[type="file"]
 * @returns {Promise<{cid: string, url: string, size: number, type: string, name: string}>}
 */
export const uploadFileToIPFS = async (file) => {
  if (!file || typeof file === "string" || !file.name) {
    throw new Error("File không hợp lệ.");
  }
  if (typeof file.size === "number" && file.size <= 0) {
    throw new Error("File rỗng (0 byte), không thể upload.");
  }
  const maxBytes = getMaxFileSizeBytes();
  if (typeof file.size === "number" && file.size > maxBytes) {
    throw new Error(
      `Kích thước file vượt quá giới hạn (${Math.round(maxBytes / (1024 * 1024))} MB).`
    );
  }

  const cacheKey = `${file.name}:${file.size}:${file.lastModified || 0}:${file.type}`;
  if (fileUploadCache.has(cacheKey)) {
    return fileUploadCache.get(cacheKey);
  }

  const formData = new FormData();
  formData.append("file", file);

  let response;
  try {
    response = await fetch(getApiUrl("/api/ipfs/pin-file"), {
      method: "POST",
      body: formData,
    });
  } catch (error) {
    throw new Error(`Không thể kết nối đến IPFS server: ${error.message}`);
  }

  const body = await parseResponseBody(response);
  if (!response.ok) {
    throw new Error(
      `Upload file thất bại (${response.status}): ${readErrorFromResponse(
        body,
        response.statusText || "IPFS server từ chối yêu cầu"
      )}`
    );
  }

  const cid = assertCid(body.cid || body.IpfsHash, "IPFS file upload");
  const result = {
    cid,
    url: getIPFSUrl(cid),
    size: Number(body.size || body.PinSize || file.size || 0),
    type: file.type || "application/octet-stream",
    name: file.name,
  };

  fileUploadCache.set(cacheKey, result);
  return result;
};

/**
 * Upload metadata JSON lên IPFS qua backend proxy.
 * @param {Object} metadata
 * @returns {Promise<{cid: string, url: string}>}
 */
export const uploadJSONToIPFS = async (metadata) => {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("Metadata không hợp lệ.");
  }

  const cacheKey = JSON.stringify(metadata);
  if (jsonUploadCache.has(cacheKey)) {
    return jsonUploadCache.get(cacheKey);
  }

  let response;
  try {
    response = await fetch(getApiUrl("/api/ipfs/pin-json"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(metadata),
    });
  } catch (error) {
    throw new Error(`Không thể kết nối đến IPFS server: ${error.message}`);
  }

  const body = await parseResponseBody(response);
  if (!response.ok) {
    throw new Error(
      `Upload metadata thất bại (${response.status}): ${readErrorFromResponse(
        body,
        response.statusText || "IPFS server từ chối yêu cầu"
      )}`
    );
  }

  const cid = assertCid(body.cid || body.IpfsHash, "IPFS metadata upload");
  const result = {
    cid,
    url: getIPFSUrl(cid),
  };

  jsonUploadCache.set(cacheKey, result);
  return result;
};

/**
 * Chuyển CID (hoặc ipfs:// URI) thành URL gateway để đọc.
 * @param {string} cid
 * @returns {string}
 */
export const getIPFSUrl = (cid) => {
  if (!cid || typeof cid !== "string") return "";
  if (/^(https?:\/\/|data:|\/|\.\/|\.\.\/)/i.test(cid)) return cid;
  const cleanCid = cid.replace(/^ipfs:\/\//i, "").replace(/^\/+/, "");
  if (!cleanCid) return "";
  return `${getActiveGateway().replace(/\/+$/, "")}/${cleanCid}`;
};

const EXTRA_IPFS_GATEWAYS = [
  FALLBACK_IPFS_GATEWAY,
  "https://ipfs.io/ipfs",
  "https://dweb.link/ipfs",
];

/**
 * Trả về danh sách URL gateway dự phòng theo thứ tự ưu tiên để tự động fallback khi tải ảnh/file IPFS.
 * @param {string} cidOrUri
 * @returns {string[]}
 */
export const getIPFSUrlCandidates = (cidOrUri) => {
  if (!cidOrUri || typeof cidOrUri !== "string") return [];
  if (/^(data:|\/|\.\/|\.\.\/)/i.test(cidOrUri)) return [cidOrUri];

  const ipfsGatewayMatch = cidOrUri.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/i);
  const cleanCid = ipfsGatewayMatch
    ? ipfsGatewayMatch[1].replace(/^\/+/, "")
    : /^https?:\/\//i.test(cidOrUri)
      ? ""
      : cidOrUri.replace(/^ipfs:\/\//i, "").replace(/^\/+/, "");

  if (!cleanCid) {
    return [cidOrUri];
  }

  const gateways = [
    getActiveGateway().replace(/\/+$/, ""),
    ...EXTRA_IPFS_GATEWAYS,
  ];
  const urls = [];
  if (/^https?:\/\//i.test(cidOrUri)) {
    urls.push(cidOrUri);
  }
  for (const gw of gateways) {
    const candidate = `${gw.replace(/\/+$/, "")}/${cleanCid}`;
    if (!urls.includes(candidate)) {
      urls.push(candidate);
    }
  }
  return urls;
};

/**
 * Chuẩn hóa tokenURI/metadata URI thành URL đọc được.
 */
export const resolveIPFSUrl = (uri) => getIPFSUrl(uri);

/**
 * Đọc JSON từ IPFS qua gateway (có fallback gateway khi CID mới pin chưa kịp đồng bộ).
 * @param {string} cidOrUri
 * @returns {Promise<Object>}
 */
export const fetchJSONFromIPFS = async (cidOrUri) => {
  const url = getIPFSUrl(cidOrUri);
  if (!url) {
    throw new Error("CID/URI IPFS không hợp lệ.");
  }

  const urlsToTry = [url];
  if (
    typeof cidOrUri === "string" &&
    !/^(https?:\/\/|data:|\/|\.\/|\.\.\/)/i.test(cidOrUri)
  ) {
    const cleanCid = cidOrUri.replace(/^ipfs:\/\//i, "").replace(/^\/+/, "");
    const fallbackUrl = `${FALLBACK_IPFS_GATEWAY}/${cleanCid}`;
    if (fallbackUrl !== url) {
      urlsToTry.push(fallbackUrl);
    }
  }

  let lastError = null;
  for (const candidateUrl of urlsToTry) {
    let response;
    try {
      response = await fetch(candidateUrl);
    } catch (error) {
      lastError = new Error(`Không thể tải dữ liệu từ IPFS: ${error.message}`);
      continue;
    }

    if (!response.ok) {
      lastError = new Error(
        `Không thể tải dữ liệu từ IPFS (${response.status} ${response.statusText}).`
      );
      continue;
    }

    try {
      return await response.json();
    } catch (error) {
      throw new Error("Dữ liệu IPFS không phải JSON hợp lệ.");
    }
  }

  throw lastError || new Error("Không thể tải dữ liệu từ IPFS.");
};

export const __clearIPFSUploadCache = () => {
  fileUploadCache.clear();
  jsonUploadCache.clear();
  cachedStatus = null;
  statusPromise = null;
};

export const __setIPFSStatusForTest = (status) => {
  cachedStatus = status;
};
