import { getIPFSUrl } from "../utils/ipfs";
import IPFSImage from "./IPFSImage";

const isImageDocument = (doc) => {
  if (!doc) return false;
  if (typeof doc.fileType === "string" && doc.fileType.toLowerCase().startsWith("image/")) {
    return true;
  }
  const target = `${doc.fileName || ""} ${doc.name || ""}`.toLowerCase();
  return /\.(png|jpe?g|gif|webp|bmp|svg)(\s|$)/.test(target);
};

/**
 * DocumentList - Hiển thị tài liệu đã được smart contract ghi nhận.
 * Metadata/file thực tế nằm trên IPFS; danh sách này chỉ chứa dữ liệu on-chain.
 */
function DocumentList({ documents = [], className = "" }) {
  if (!documents || documents.length === 0) {
    return (
      <div className={`document-list ${className}`}>
        <h4>Tài liệu đã ghi nhận on-chain</h4>
        <p className="document-list__empty">
          Chưa có tài liệu nào được lưu trong smart contract.
        </p>
      </div>
    );
  }

  return (
    <div className={`document-list ${className}`}>
      <h4>Tài liệu đã ghi nhận on-chain ({documents.length})</h4>
      <p className="document-list__note">
        Nội dung file và metadata được lưu trên IPFS; CID đã được ghi on-chain.
      </p>
      <ul className="document-list__items">
        {documents.map((doc, index) => {
          const fileUrl = doc.fileUrl || getIPFSUrl(doc.cid);
          const metadataUrl = doc.metadataUrl || getIPFSUrl(doc.metadataCid);
          const isImage = isImageDocument(doc) && (doc.cid || doc.fileUrl);

          return (
            <li
              key={`${index}-${doc.cid || doc.metadataCid || "doc"}`}
              className="document-list__item"
            >
              <div className="document-list__info">
                <span className="document-list__name">
                  {doc.name || "Tài liệu"}
                </span>
                {doc.description && (
                  <span className="document-list__description">
                    {doc.description}
                  </span>
                )}
                <span className="document-list__type">
                  {doc.fileType || "file"}
                </span>
                {doc.fileSize > 0 && (
                  <span className="document-list__size">
                    {(doc.fileSize / 1024).toFixed(2)} KB
                  </span>
                )}
                {doc.uploadedAt > 0 && (
                  <span className="document-list__meta">
                    Upload: {new Date(doc.uploadedAt * 1000).toLocaleString()}
                    {doc.uploadedBy
                      ? ` · ${doc.uploadedBy.slice(0, 6)}...${doc.uploadedBy.slice(-4)}`
                      : ""}
                  </span>
                )}
                <span className="document-list__cid">CID: {doc.cid}</span>

                {isImage && (
                  <a
                    href={fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="document-list__preview"
                  >
                    <IPFSImage
                      src={doc.cid || doc.fileUrl}
                      alt={doc.name || "Tài liệu hình ảnh"}
                      className="document-list__preview-img"
                    />
                  </a>
                )}
              </div>
              <div className="document-list__actions">
                {fileUrl && (
                  <a
                    href={fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="document-list__link"
                  >
                    🔗 Xem file
                  </a>
                )}
                {metadataUrl && (
                  <a
                    href={metadataUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="document-list__link document-list__link--meta"
                  >
                    📄 Xem metadata
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default DocumentList;
