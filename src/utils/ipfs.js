/**
 * IPFS Utility Service cho dự án Real Estate DApp
 * - Upload file / metadata JSON lên IPFS qua Pinata Cloud
 * - Chỉ trả về kết quả khi Pinata trả về CID hợp lệ
 * - Không log hoặc expose API key; key chỉ đọc từ biến môi trường REACT_APP_*
 * - Có cache trong phiên để tránh upload lặp cùng một file/metadata
 */

const PINATA_API_URL =
  process.env.REACT_APP_PINATA_API_URL || "https://api.pinata.cloud";
const PINATA_PIN_FILE_ENDPOINT =
  process.env.REACT_APP_PINATA_PIN_FILE_ENDPOINT || "/pinning/pinFileToIPFS";
const PINATA_PIN_JSON_ENDPOINT =
  process.env.REACT_APP_PINATA_PIN_JSON_ENDPOINT || "/pinning/pinJSONToIPFS";
const IPFS_GATEWAY =
  process.env.REACT_APP_IPFS_GATEWAY || "https://ipfs.io/ipfs";

// Cache theo phiên để tránh upload trùng lặp không cần thiết.
const fileUploadCache = new Map();
const jsonUploadCache = new Map();

const getPinataHeaders = () => {
  const apiKey = process.env.REACT_APP_PINATA_API_KEY;
  const secretKey = process.env.REACT_APP_PINATA_SECRET_KEY;

  if (!apiKey || !secretKey) {
    throw new Error(
      "Chưa cấu hình Pinata API Key. Vui lòng đặt REACT_APP_PINATA_API_KEY và REACT_APP_PINATA_SECRET_KEY trong .env"
    );
  }

  return {
    pinata_api_key: apiKey,
    pinata_secret_api_key: secretKey,
  };
};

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
 * Upload một file lên IPFS qua Pinata.
 * @param {File} file - File từ input[type="file"]
 * @returns {Promise<{cid: string, url: string, size: number, type: string, name: string}>}
 */
export const uploadFileToIPFS = async (file) => {
  if (!file || typeof file === "string" || !file.name) {
    throw new Error("File không hợp lệ.");
  }

  const cacheKey = `${file.name}:${file.size}:${file.lastModified || 0}:${file.type}`;
  if (fileUploadCache.has(cacheKey)) {
    return fileUploadCache.get(cacheKey);
  }

  const headers = getPinataHeaders();
  const formData = new FormData();
  formData.append("file", file);

  let response;
  try {
    response = await fetch(`${PINATA_API_URL}${PINATA_PIN_FILE_ENDPOINT}`, {
      method: "POST",
      headers,
      body: formData,
    });
  } catch (error) {
    throw new Error(`Không thể kết nối đến IPFS: ${error.message}`);
  }

  const body = await parseResponseBody(response);
  if (!response.ok) {
    throw new Error(
      `Upload file thất bại (${response.status}): ${readErrorFromResponse(
        body,
        response.statusText || "Pinata từ chối yêu cầu"
      )}`
    );
  }

  const cid = assertCid(body.IpfsHash || body.cid, "Pinata file upload");
  const result = {
    cid,
    url: getIPFSUrl(cid),
    size: Number(body.PinSize || file.size || 0),
    type: file.type || "application/octet-stream",
    name: file.name,
  };

  fileUploadCache.set(cacheKey, result);
  return result;
};

/**
 * Upload metadata JSON lên IPFS qua Pinata.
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

  const headers = {
    ...getPinataHeaders(),
    "Content-Type": "application/json",
  };

  let response;
  try {
    response = await fetch(`${PINATA_API_URL}${PINATA_PIN_JSON_ENDPOINT}`, {
      method: "POST",
      headers,
      body: JSON.stringify(metadata),
    });
  } catch (error) {
    throw new Error(`Không thể kết nối đến IPFS: ${error.message}`);
  }

  const body = await parseResponseBody(response);
  if (!response.ok) {
    throw new Error(
      `Upload metadata thất bại (${response.status}): ${readErrorFromResponse(
        body,
        response.statusText || "Pinata từ chối yêu cầu"
      )}`
    );
  }

  const cid = assertCid(body.IpfsHash || body.cid, "Pinata metadata upload");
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
  return `${IPFS_GATEWAY.replace(/\/+$/, "")}/${cleanCid}`;
};

/**
 * Chuẩn hóa tokenURI/metadata URI thành URL đọc được.
 */
export const resolveIPFSUrl = (uri) => getIPFSUrl(uri);

/**
 * Đọc JSON từ IPFS qua gateway.
 * @param {string} cidOrUri
 * @returns {Promise<Object>}
 */
export const fetchJSONFromIPFS = async (cidOrUri) => {
  const url = getIPFSUrl(cidOrUri);
  if (!url) {
    throw new Error("CID/URI IPFS không hợp lệ.");
  }

  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(`Không thể tải dữ liệu từ IPFS: ${error.message}`);
  }

  if (!response.ok) {
    throw new Error(
      `Không thể tải dữ liệu từ IPFS (${response.status} ${response.statusText}).`
    );
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error("Dữ liệu IPFS không phải JSON hợp lệ.");
  }
};

/**
 * Kiểm tra cấu hình IPFS/Pinata.
 * @returns {boolean}
 */
export const isIPFSConfigured = () =>
  Boolean(
    process.env.REACT_APP_PINATA_API_KEY &&
      process.env.REACT_APP_PINATA_SECRET_KEY
  );

export const __clearIPFSUploadCache = () => {
  fileUploadCache.clear();
  jsonUploadCache.clear();
};
