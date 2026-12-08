import { useEffect, useRef, useState } from "react";
import {
  uploadFileToIPFS,
  uploadJSONToIPFS,
  isIPFSConfigured,
  fetchIPFSStatus,
  getMaxFileSizeBytes,
} from "../utils/ipfs";

/**
 * DocumentForm - Upload tài liệu lên IPFS một lần, sau đó chuyển payload
 * (CID + metadata) cho component cha để ghi nhận on-chain.
 *
 * Component cha PHẢI resolve promise sau khi transaction on-chain thành công.
 * Nếu transaction thất bại, form hiển thị lỗi và không báo "đã lưu on-chain".
 */
function DocumentForm({
  tokenId,
  onDocumentAdded,
  disabled = false,
  className = "",
}) {
  const [file, setFile] = useState(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [ipfsStatus, setIpfsStatus] = useState(() => ({
    loading: !isIPFSConfigured() && typeof fetchIPFSStatus === "function",
    configured: isIPFSConfigured(),
    unreachable: false,
  }));
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (isIPFSConfigured() || typeof fetchIPFSStatus !== "function") {
      setIpfsStatus({ loading: false, configured: isIPFSConfigured(), unreachable: false });
      return undefined;
    }
    let active = true;
    fetchIPFSStatus().then((next) => {
      if (!active) return;
      setIpfsStatus({
        loading: false,
        configured: Boolean(next?.configured),
        unreachable: Boolean(next?.unreachable),
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const handleFileChange = (event) => {
    const selected = event.target.files[0] || null;
    setFile(selected);
    setError("");
    setSuccess("");
    setStatus("");
    if (selected && typeof selected.size === "number") {
      if (selected.size <= 0) {
        setError("File rỗng (0 byte), không thể upload.");
      } else if (
        typeof getMaxFileSizeBytes === "function" &&
        selected.size > getMaxFileSizeBytes()
      ) {
        setError("Kích thước file vượt quá giới hạn cho phép.");
      }
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setStatus("");

    if (!file) {
      setError("Vui lòng chọn file để upload.");
      return;
    }
    if (typeof file.size === "number" && file.size <= 0) {
      setError("File rỗng (0 byte), không thể upload.");
      return;
    }
    if (
      typeof file.size === "number" &&
      typeof getMaxFileSizeBytes === "function" &&
      file.size > getMaxFileSizeBytes()
    ) {
      setError("Kích thước file vượt quá giới hạn cho phép.");
      return;
    }
    if (!name.trim()) {
      setError("Vui lòng nhập tên tài liệu.");
      return;
    }
    if (!onDocumentAdded) {
      setError("Chưa có hàm xử lý lưu tài liệu on-chain.");
      return;
    }
    if (!ipfsStatus.configured && !isIPFSConfigured()) {
      setError(
        ipfsStatus.unreachable
          ? "Không thể kết nối đến backend IPFS server. Hãy khởi động server (npm run server hoặc npm run dev)."
          : "Chưa cấu hình Pinata trên server. Vui lòng thiết lập PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env."
      );
      return;
    }

    setUploading(true);
    let fileResult = null;
    let metadataResult = null;

    try {
      setStatus("Đang upload file lên IPFS...");
      fileResult = await uploadFileToIPFS(file);

      const metadata = {
        name: name.trim(),
        description: description.trim(),
        fileCid: fileResult.cid,
        fileUrl: fileResult.url,
        fileType: fileResult.type,
        fileSize: fileResult.size,
        fileName: fileResult.name,
        tokenId,
        uploadedAt: new Date().toISOString(),
        dataVisibility: "public-ipfs",
      };

      setStatus("Đang upload metadata lên IPFS...");
      metadataResult = await uploadJSONToIPFS(metadata);

      setStatus("Đang lưu thông tin tài liệu vào smart contract...");
      const saved = await onDocumentAdded({
        tokenId,
        name: metadata.name,
        description: metadata.description,
        fileCid: fileResult.cid,
        fileUrl: fileResult.url,
        metadataCid: metadataResult.cid,
        metadataUrl: metadataResult.url,
        fileType: fileResult.type,
        fileSize: fileResult.size,
        fileName: fileResult.name,
        uploadedAt: metadata.uploadedAt,
      });

      if (saved === false) {
        throw new Error("Transaction on-chain không được xác nhận.");
      }

      setSuccess(
        `Đã upload IPFS và lưu tài liệu "${metadata.name}" on-chain thành công.`
      );
      setFile(null);
      setName("");
      setDescription("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (err) {
      console.error("Lỗi upload/lưu tài liệu:", err);
      if (fileResult) {
        setError(
          `File và metadata đã được upload lên IPFS (file CID: ${fileResult.cid}), nhưng lưu on-chain thất bại: ${
            err.reason || err.message || "transaction không thành công"
          }. Tài liệu chưa được ghi nhận trong smart contract.`
        );
      } else {
        setError(err.message || "Có lỗi xảy ra khi upload tài liệu.");
      }
    } finally {
      setStatus("");
      setUploading(false);
    }
  };

  return (
    <div className={`document-form ${className}`}>
      <h4>Upload tài liệu mới</h4>
      <form onSubmit={handleSubmit} className="document-form__form">
        <div className="document-form__group">
          <label>Chọn file (hình ảnh, PDF, video...)</label>
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileChange}
            disabled={disabled || uploading}
            className="document-form__input"
          />
        </div>

        <div className="document-form__group">
          <label>Tên tài liệu</label>
          <input
            type="text"
            placeholder="Ví dụ: Sổ hồng, Hợp đồng mua bán..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={disabled || uploading}
            className="document-form__input"
            required
          />
        </div>

        <div className="document-form__group">
          <label>Mô tả</label>
          <textarea
            placeholder="Mô tả chi tiết về tài liệu..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={disabled || uploading}
            className="document-form__textarea"
          />
        </div>

        <button
          type="submit"
          disabled={
            disabled ||
            uploading ||
            ipfsStatus.loading ||
            (!ipfsStatus.configured && !isIPFSConfigured()) ||
            !file ||
            !name.trim()
          }
          className="document-form__button"
        >
          {uploading
            ? "Đang xử lý..."
            : ipfsStatus.loading
              ? "Đang kiểm tra IPFS..."
              : "Upload IPFS và lưu on-chain"}
        </button>
      </form>

      {status && <div className="document-form__status">{status}</div>}
      {error && <div className="document-form__error">{error}</div>}
      {success && <div className="document-form__success">{success}</div>}

      {!ipfsStatus.loading &&
        !ipfsStatus.configured &&
        !isIPFSConfigured() &&
        !error &&
        !success && (
          <div className="document-form__hint">
            ℹ️{" "}
            {ipfsStatus.unreachable
              ? "Không thể kết nối đến backend IPFS server (/api/ipfs/status). Hãy chạy backend server (npm run server hoặc npm run dev)."
              : "Chưa cấu hình Pinata trên server. Upload sẽ bị khóa cho đến khi có PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env."}
          </div>
        )}

      <div className="document-form__hint">
        ⚠️ Dữ liệu upload lên IPFS công khai là vĩnh viễn và ai cũng đọc được.
        Không upload giấy tờ riêng tư/chưa được phép công khai.
      </div>
    </div>
  );
}

export default DocumentForm;
