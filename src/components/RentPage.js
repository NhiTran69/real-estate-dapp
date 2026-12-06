import { useCallback, useEffect, useState } from "react";
import {
  uploadFileToIPFS,
  uploadJSONToIPFS,
  isIPFSConfigured,
  getIPFSUrl,
  getMaxFileSizeBytes,
} from "../utils/ipfs";
import useIPFSStatus from "../utils/useIPFSStatus";
import DocumentList from "./DocumentList";
import DocumentForm from "./DocumentForm";

function RentPage({ realEstate, account, onBack, onPropertyListed }) {
  const [formData, setFormData] = useState({
    name: "",
    city: "",
    address: "",
    description: "",
    monthlyRent: "",
    leaseTerm: "",
  });

  const [imageFile, setImageFile] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [statusType, setStatusType] = useState("info");
  const [minting, setMinting] = useState(false);
  // tokenURI đã upload IPFS; giữ lại để thử mint lại mà không upload lặp.
  const [preparedTokenUri, setPreparedTokenUri] = useState("");
  const [mintedTokenId, setMintedTokenId] = useState(null);
  const [ownerAddress, setOwnerAddress] = useState("");
  const { configured: ipfsReady } = useIPFSStatus();

  const showStatus = (message, type = "info") => {
    setUploadStatus(message);
    setStatusType(type);
  };

  const fetchDocuments = useCallback(
    async (tokenId) => {
      if (!realEstate) return;
      setDocumentsLoading(true);
      try {
        const [
          cids,
          metadataCids,
          names,
          descriptions,
          fileTypes,
          fileSizes,
          uploadedBys,
          uploadedAts,
        ] = await realEstate.getPropertyDocuments(tokenId);

        const docList = [];
        for (let i = 0; i < cids.length; i++) {
          docList.push({
            cid: cids[i],
            metadataCid: metadataCids[i],
            name: names[i],
            description: descriptions[i],
            fileType: fileTypes[i],
            fileSize: Number(fileSizes[i]),
            uploadedBy: uploadedBys[i],
            uploadedAt: Number(uploadedAts[i]),
            fileUrl: getIPFSUrl(cids[i]),
            metadataUrl: getIPFSUrl(metadataCids[i]),
            onChain: true,
          });
        }
        setDocuments(docList);
      } catch (error) {
        console.error("Lỗi tải tài liệu Rent:", error);
        setDocuments([]);
      } finally {
        setDocumentsLoading(false);
      }
    },
    [realEstate]
  );

  useEffect(() => {
    const loadOwnership = async () => {
      if (!mintedTokenId || !realEstate) {
        setOwnerAddress("");
        return;
      }
      try {
        const owner = await realEstate.ownerOf(mintedTokenId);
        setOwnerAddress(owner);
        await fetchDocuments(mintedTokenId);
      } catch (error) {
        console.error("Không thể đọc chủ sở hữu NFT thuê:", error);
        setOwnerAddress("");
      }
    };
    loadOwnership();
  }, [mintedTokenId, realEstate, fetchDocuments]);

  const handleInputChange = (key, value) => {
    setFormData({ ...formData, [key]: value });
    setUploadStatus("");
    setPreparedTokenUri("");
  };

  const validateImage = (file) => {
    if (!file) return "";
    if (file.type && !file.type.startsWith("image/")) {
      return "File đã chọn không phải hình ảnh hợp lệ.";
    }
    if (typeof file.size === "number" && file.size <= 0) {
      return "File hình ảnh rỗng (0 byte).";
    }
    if (typeof file.size === "number" && file.size > getMaxFileSizeBytes()) {
      return "Kích thước hình ảnh vượt quá giới hạn cho phép.";
    }
    return "";
  };

  const handleAddDocument = async (payload) => {
    if (!realEstate || !mintedTokenId) {
      throw new Error("Chưa có bất động sản nào được đăng.");
    }
    if (Number(payload.tokenId) !== Number(mintedTokenId)) {
      throw new Error("TokenId tài liệu không khớp bất động sản.");
    }
    if (
      !ownerAddress ||
      ownerAddress.toLowerCase() !== account.toLowerCase()
    ) {
      throw new Error("Chỉ chủ sở hữu NFT mới được thêm tài liệu.");
    }

    try {
      showStatus("Đang gửi giao dịch addDocument...");
      const countBefore = await realEstate.propertyDocumentCount(mintedTokenId);
      const tx = await realEstate.addDocument(
        mintedTokenId,
        payload.fileCid,
        payload.metadataCid,
        payload.name,
        payload.description || "",
        payload.fileType || "application/octet-stream",
        payload.fileSize || 0
      );
      const receipt = await tx.wait();
      if (receipt.status !== 1) {
        throw new Error("Transaction addDocument thất bại.");
      }
      const countAfter = await realEstate.propertyDocumentCount(mintedTokenId);
      if (!countAfter.gt(countBefore)) {
        throw new Error("Blockchain chưa ghi nhận tài liệu mới.");
      }
      await fetchDocuments(mintedTokenId);
      showStatus(`Đã lưu tài liệu "${payload.name}" on-chain.`, "success");
      return true;
    } catch (error) {
      const message =
        error.reason || error.message || "Lưu tài liệu thất bại.";
      showStatus(message, "error");
      throw new Error(message);
    }
  };

  const findMintedTokenId = (receipt) => {
    const transferEvent = receipt.events?.find(
      (event) =>
        event.event === "Transfer" &&
        event.args?.to?.toLowerCase() === account.toLowerCase()
    );
    return transferEvent ? transferEvent.args.tokenId.toString() : null;
  };

  const handleCreateListing = async (event) => {
    if (event) event.preventDefault();

    if (!realEstate) {
      showStatus("Chưa khởi tạo hợp đồng.", "error");
      return;
    }
    if (
      !formData.name.trim() ||
      !formData.city.trim() ||
      !formData.address.trim() ||
      !formData.monthlyRent
    ) {
      showStatus("Vui lòng điền đầy đủ thông tin bắt buộc.", "error");
      return;
    }
    if (Number(formData.monthlyRent) <= 0) {
      showStatus("Giá thuê phải lớn hơn 0.", "error");
      return;
    }
    const imageError = validateImage(imageFile);
    if (imageError) {
      showStatus(imageError, "error");
      return;
    }
    if (!ipfsReady && !isIPFSConfigured()) {
      showStatus(
        "Chưa cấu hình Pinata trên server. Vui lòng thiết lập PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env.",
        "error"
      );
      return;
    }

    setMinting(true);
    try {
      let tokenUri = preparedTokenUri;
      if (!tokenUri) {
        let image = { cid: "", url: "" };
        if (imageFile) {
          showStatus("Đang upload hình ảnh lên IPFS...");
          image = await uploadFileToIPFS(imageFile);
        }

        const metadata = {
          name: formData.name.trim(),
          description: formData.description.trim(),
          address: formData.address.trim(),
          city: formData.city.trim(),
          monthlyRent: formData.monthlyRent,
          price: formData.monthlyRent,
          leaseTerm: formData.leaseTerm,
          listingType: "rent",
          image: image.cid ? `ipfs://${image.cid}` : "",
          createdAt: new Date().toISOString(),
          owner: account,
          dataVisibility: "public-ipfs",
        };

        showStatus("Đang upload metadata lên IPFS...");
        const metadataResult = await uploadJSONToIPFS(metadata);
        if (!metadataResult.cid) {
          throw new Error("Không nhận được metadata CID hợp lệ.");
        }
        tokenUri = `ipfs://${metadataResult.cid}`;
        setPreparedTokenUri(tokenUri);
      }

      showStatus("Đang mint NFT lên blockchain...");
      const tx = await realEstate.mint(tokenUri);
      const receipt = await tx.wait();
      if (receipt.status !== 1) {
        throw new Error("Transaction mint thất bại.");
      }

      const newTokenId = findMintedTokenId(receipt);
      if (!newTokenId) {
        throw new Error(
          "Mint thành công nhưng không lấy được tokenId từ event Transfer."
        );
      }

      setMintedTokenId(newTokenId);
      setOwnerAddress(account);
      showStatus(
        `Đăng tin cho thuê thành công! Mã bất động sản: #${newTokenId}`,
        "success"
      );
      if (onPropertyListed) {
        await onPropertyListed();
      }
    } catch (error) {
      console.error("Lỗi đăng tin Rent:", error);
      showStatus(
        error.reason || error.message || "Đăng tin thất bại.",
        "error"
      );
    } finally {
      setMinting(false);
    }
  };

  if (!realEstate || !account) {
    return (
      <div className="rent-page">
        <div className="rent-page__error">
          Vui lòng kết nối ví và đảm bảo hợp đồng RealEstate đã được cấu hình.
        </div>
      </div>
    );
  }

  const isOwner =
    Boolean(ownerAddress) &&
    Boolean(account) &&
    ownerAddress.toLowerCase() === account.toLowerCase();

  return (
    <div className="rent-page">
      <div className="rent-page__header">
        <h1 onClick={onBack} style={{ cursor: "pointer", display: "inline-block" }}>
          ← Quay lại
        </h1>
        <h1>Đăng tin Cho Thuê</h1>
      </div>

      {uploadStatus && (
        <p
          className={`rent-page__status rent-page__status--${statusType}`}
          role={statusType === "error" ? "alert" : "status"}
        >
          {uploadStatus}
        </p>
      )}

      {!mintedTokenId ? (
        <>
          <form onSubmit={handleCreateListing} className="rent-page__form">
            <div className="rent-page__group">
              <label>Tên bất động sản</label>
              <input
                type="text"
                placeholder="Ví dụ: Căn hộ cho thuê tại Q1, TP.HCM"
                value={formData.name}
                onChange={(e) => handleInputChange("name", e.target.value)}
                disabled={minting}
                className="rent-page__input"
                required
              />
            </div>

            <div className="rent-page__group">
              <label>Thành phố</label>
              <input
                type="text"
                placeholder="Ví dụ: Ho Chi Minh City"
                value={formData.city}
                onChange={(e) => handleInputChange("city", e.target.value)}
                disabled={minting}
                className="rent-page__input"
                required
              />
            </div>

            <div className="rent-page__group">
              <label>Địa chỉ chi tiết</label>
              <input
                type="text"
                placeholder="Ví dụ: 88 Nguyen Hue, District 1"
                value={formData.address}
                onChange={(e) => handleInputChange("address", e.target.value)}
                disabled={minting}
                className="rent-page__input"
                required
              />
            </div>

            <div className="rent-page__group">
              <label>Mô tả</label>
              <textarea
                placeholder="Mô tả chi tiết về căn hộ/nhà cho thuê..."
                value={formData.description}
                onChange={(e) => handleInputChange("description", e.target.value)}
                disabled={minting}
                className="rent-page__textarea"
              />
            </div>

            <div className="rent-page__group">
              <label>Giá thuê/tháng (USD)</label>
              <input
                type="number"
                min="0"
                placeholder="Ví dụ: 500"
                value={formData.monthlyRent}
                onChange={(e) => handleInputChange("monthlyRent", e.target.value)}
                disabled={minting}
                className="rent-page__input"
                required
              />
            </div>

            <div className="rent-page__group">
              <label>Hợp đồng thuê (tháng)</label>
              <input
                type="text"
                placeholder="Ví dụ: 12 tháng"
                value={formData.leaseTerm}
                onChange={(e) => handleInputChange("leaseTerm", e.target.value)}
                disabled={minting}
                className="rent-page__input"
              />
            </div>

            <div className="rent-page__group">
              <label>Ảnh minh họa (tùy chọn)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  setImageFile(e.target.files[0] || null);
                  setPreparedTokenUri("");
                }}
                disabled={minting}
                className="rent-page__input"
              />
            </div>

            <button
              type="submit"
              disabled={minting || !ipfsReady}
              className="rent-page__submit"
            >
              {minting ? "Đang đăng tin..." : "Đăng tin Cho Thuê"}
            </button>
          </form>

          <div className="rent-page__note">
            {!ipfsReady && (
              <p>
                ⚠️ Để đăng tin thật, vui lòng cấu hình Pinata trên server trong
                file .env (PINATA_JWT hoặc PINATA_API_KEY và PINATA_SECRET_KEY).
              </p>
            )}
            <p>
              ℹ️ Hình ảnh và metadata sẽ công khai trên IPFS. Không upload thông
              tin riêng tư.
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="rent-page__success">
            <h2>Bất động sản đã đăng: #{mintedTokenId}</h2>
            <p>
              {isOwner
                ? "Bạn có thể upload thêm tài liệu cho bất động sản này."
                : "Ví hiện tại không phải chủ sở hữu NFT nên không thể thêm tài liệu."}
            </p>
          </div>

          {documentsLoading && <p>Đang tải tài liệu...</p>}

          {!documentsLoading && (
            <>
              <DocumentList
                documents={documents}
                className="rent-page__doc-list"
              />

              {isOwner && (
                <DocumentForm
                  tokenId={mintedTokenId}
                  onDocumentAdded={handleAddDocument}
                  disabled={!ipfsReady}
                />
              )}
            </>
          )}

          <button onClick={onBack} className="rent-page__back">
            Quay lại danh sách
          </button>
        </>
      )}
    </div>
  );
}

export default RentPage;
