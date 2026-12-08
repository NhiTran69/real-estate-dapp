import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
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

const INITIAL_FORM = {
  name: "",
  city: "",
  address: "",
  description: "",
  monthlyRent: "",
  securityDeposit: "",
  leaseMonths: "12",
};

const MAX_LEASE_MONTHS = 120;

const parseEthAmount = (value) => {
  try {
    return ethers.utils.parseEther(String(value).trim());
  } catch {
    return null;
  }
};

/**
 * Trang Rent: upload ảnh + metadata lên IPFS, mint NFT, approve contract
 * Rental rồi gọi listForRent() on-chain. Tiền thuê và tiền cọc tính bằng ETH.
 * Mỗi bước được giữ lại để có thể "Tiếp tục" khi thất bại mà không upload
 * hoặc mint lặp.
 */
function RentPage({ realEstate, rental, account, onBack, onPropertyListed }) {
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [imageFile, setImageFile] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [statusType, setStatusType] = useState("info");
  const [busy, setBusy] = useState(false);
  // tokenURI đã upload IPFS; giữ lại để thử lại mà không upload lặp.
  const [preparedTokenUri, setPreparedTokenUri] = useState("");
  const [mintedTokenId, setMintedTokenId] = useState(null);
  const [listed, setListed] = useState(false);
  const [landlordAddress, setLandlordAddress] = useState("");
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

  // Sau khi niêm yết, NFT do Rental giữ; landlord lấy từ rentals(tokenId).
  useEffect(() => {
    const loadLandlord = async () => {
      if (!listed || !mintedTokenId || !rental) {
        setLandlordAddress("");
        return;
      }
      try {
        const info = await rental.rentals(mintedTokenId);
        setLandlordAddress(info.landlord);
        await fetchDocuments(mintedTokenId);
      } catch (error) {
        console.error("Không thể đọc thông tin cho thuê:", error);
        setLandlordAddress("");
      }
    };
    loadLandlord();
  }, [listed, mintedTokenId, rental, fetchDocuments]);

  const isLandlord =
    Boolean(landlordAddress) &&
    Boolean(account) &&
    landlordAddress.toLowerCase() === account.toLowerCase();

  const handleInputChange = (key, value) => {
    setFormData((current) => ({ ...current, [key]: value }));
    setUploadStatus("");
    if (!mintedTokenId) {
      setPreparedTokenUri("");
    }
  };

  const validate = () => {
    if (
      !formData.name.trim() ||
      !formData.city.trim() ||
      !formData.address.trim()
    ) {
      return "Vui lòng điền đầy đủ tên, thành phố và địa chỉ.";
    }

    const rentWei = parseEthAmount(formData.monthlyRent);
    if (!formData.monthlyRent || !rentWei || rentWei.lte(0)) {
      return "Giá thuê/tháng phải lớn hơn 0 ETH.";
    }

    const depositWei =
      formData.securityDeposit === ""
        ? ethers.constants.Zero
        : parseEthAmount(formData.securityDeposit);
    if (!depositWei || depositWei.lt(0)) {
      return "Tiền cọc không hợp lệ.";
    }

    const months = Number(formData.leaseMonths);
    if (!Number.isInteger(months) || months < 1 || months > MAX_LEASE_MONTHS) {
      return `Thời hạn thuê phải là số nguyên từ 1 đến ${MAX_LEASE_MONTHS} tháng.`;
    }

    if (imageFile) {
      if (imageFile.type && !imageFile.type.startsWith("image/")) {
        return "File đã chọn không phải hình ảnh hợp lệ.";
      }
      if (typeof imageFile.size === "number" && imageFile.size <= 0) {
        return "File hình ảnh rỗng (0 byte).";
      }
      if (
        typeof imageFile.size === "number" &&
        imageFile.size > getMaxFileSizeBytes()
      ) {
        return "Kích thước hình ảnh vượt quá giới hạn cho phép.";
      }
    }

    return "";
  };

  const findMintedTokenId = (receipt) => {
    const transferEvent = receipt.events?.find(
      (event) =>
        event.event === "Transfer" &&
        event.args?.to?.toLowerCase() === account.toLowerCase()
    );
    return transferEvent ? transferEvent.args.tokenId.toString() : null;
  };

  const approveAndListForRent = async (tokenId) => {
    const rentWei = parseEthAmount(formData.monthlyRent);
    const depositWei =
      formData.securityDeposit === ""
        ? ethers.constants.Zero
        : parseEthAmount(formData.securityDeposit);
    const months = Number(formData.leaseMonths);

    const existing = await rental.rentals(tokenId);
    if (Number(existing.status) !== 0) {
      return;
    }

    const approved = await realEstate.getApproved(tokenId);
    if (approved.toLowerCase() !== rental.address.toLowerCase()) {
      showStatus("Đang approve NFT cho contract Rental...");
      const approveTx = await realEstate.approve(rental.address, tokenId);
      const approveReceipt = await approveTx.wait();
      if (approveReceipt.status !== 1) {
        throw new Error("Transaction approve NFT thất bại.");
      }
    }

    showStatus("Đang niêm yết cho thuê on-chain...");
    const listTx = await rental.listForRent(tokenId, rentWei, depositWei, months);
    const listReceipt = await listTx.wait();
    if (listReceipt.status !== 1) {
      throw new Error("Transaction listForRent() thất bại.");
    }

    const info = await rental.rentals(tokenId);
    if (
      Number(info.status) !== 1 ||
      info.landlord.toLowerCase() !== account.toLowerCase() ||
      !info.monthlyRent.eq(rentWei)
    ) {
      throw new Error("Blockchain chưa ghi nhận tin cho thuê đúng thông tin.");
    }
  };

  const handleCreateListing = async (event) => {
    if (event) event.preventDefault();

    if (!realEstate || !rental) {
      showStatus("Chưa khởi tạo hợp đồng RealEstate/Rental.", "error");
      return;
    }
    const validationError = validate();
    if (validationError) {
      showStatus(validationError, "error");
      return;
    }
    if (!ipfsReady && !isIPFSConfigured()) {
      showStatus(
        "Chưa cấu hình Pinata trên server. Vui lòng thiết lập PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env.",
        "error"
      );
      return;
    }

    setBusy(true);
    let tokenId = mintedTokenId;
    try {
      // Bước 1: upload IPFS (một lần cho mỗi bộ dữ liệu).
      let tokenUri = preparedTokenUri;
      if (!tokenUri && !tokenId) {
        let image = { cid: "", url: "" };
        if (imageFile) {
          showStatus("Đang upload hình ảnh lên IPFS...");
          image = await uploadFileToIPFS(imageFile);
        }

        const monthlyRent = String(formData.monthlyRent).trim();
        const metadata = {
          name: formData.name.trim(),
          description: formData.description.trim(),
          address: formData.address.trim(),
          city: formData.city.trim(),
          listingType: "rent",
          rentCurrency: "ETH",
          monthlyRent,
          price: monthlyRent,
          securityDeposit: String(formData.securityDeposit || "0").trim(),
          leaseMonths: Number(formData.leaseMonths),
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

      // Bước 2: mint NFT nếu chưa mint.
      if (!tokenId) {
        showStatus("Đang mint NFT lên blockchain...");
        const tx = await realEstate.mint(tokenUri);
        const receipt = await tx.wait();
        if (receipt.status !== 1) {
          throw new Error("Transaction mint thất bại.");
        }
        tokenId = findMintedTokenId(receipt);
        if (!tokenId) {
          throw new Error(
            "Mint thành công nhưng không lấy được tokenId từ event Transfer."
          );
        }
        setMintedTokenId(tokenId);
      }

      // Bước 3: approve + listForRent.
      await approveAndListForRent(tokenId);

      setListed(true);
      showStatus(
        `Đăng tin cho thuê thành công! Bất động sản #${tokenId} đã được niêm yết on-chain.`,
        "success"
      );
      if (onPropertyListed) {
        await onPropertyListed();
      }
    } catch (error) {
      console.error("Lỗi đăng tin Rent:", error);
      const prefix = tokenId
        ? `NFT #${tokenId} đã mint nhưng chưa niêm yết cho thuê. Bấm "Tiếp tục" để thử lại (không mint lặp). `
        : "";
      showStatus(
        `${prefix}${error.reason || error.message || "Đăng tin thất bại."}`,
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddDocument = async (payload) => {
    if (!rental || !mintedTokenId) {
      throw new Error("Chưa có bất động sản nào được đăng.");
    }
    if (Number(payload.tokenId) !== Number(mintedTokenId)) {
      throw new Error("TokenId tài liệu không khớp bất động sản.");
    }
    if (!isLandlord) {
      throw new Error("Chỉ chủ nhà mới được thêm tài liệu.");
    }

    try {
      showStatus("Đang gửi giao dịch addDocument...");
      const countBefore = await realEstate.propertyDocumentCount(mintedTokenId);
      const tx = await rental.addPropertyDocument(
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

  const resetAll = () => {
    setFormData(INITIAL_FORM);
    setImageFile(null);
    setPreparedTokenUri("");
    setMintedTokenId(null);
    setListed(false);
    setDocuments([]);
    setUploadStatus("");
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

  if (!rental) {
    return (
      <div className="rent-page">
        <div className="rent-page__error">
          Chưa cấu hình contract Rental cho mạng hiện tại. Hãy chạy lại
          <code> npm run deploy </code> để deploy Rental và cập nhật
          src/config.json.
        </div>
      </div>
    );
  }

  const formLocked = busy || Boolean(mintedTokenId);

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

      {!listed ? (
        <>
          <form onSubmit={handleCreateListing} className="rent-page__form">
            <div className="rent-page__group">
              <label>Tên bất động sản *</label>
              <input
                type="text"
                placeholder="Ví dụ: Căn hộ cho thuê tại Q1, TP.HCM"
                value={formData.name}
                onChange={(e) => handleInputChange("name", e.target.value)}
                disabled={formLocked}
                className="rent-page__input"
                required
              />
            </div>

            <div className="rent-page__group">
              <label>Thành phố *</label>
              <input
                type="text"
                placeholder="Ví dụ: Ho Chi Minh City"
                value={formData.city}
                onChange={(e) => handleInputChange("city", e.target.value)}
                disabled={formLocked}
                className="rent-page__input"
                required
              />
            </div>

            <div className="rent-page__group">
              <label>Địa chỉ chi tiết *</label>
              <input
                type="text"
                placeholder="Ví dụ: 88 Nguyen Hue, District 1"
                value={formData.address}
                onChange={(e) => handleInputChange("address", e.target.value)}
                disabled={formLocked}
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
                disabled={formLocked}
                className="rent-page__textarea"
              />
            </div>

            <div className="sell-page__grid">
              <div className="rent-page__group">
                <label>Giá thuê/tháng (ETH) *</label>
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  placeholder="Ví dụ: 0.5"
                  value={formData.monthlyRent}
                  onChange={(e) => handleInputChange("monthlyRent", e.target.value)}
                  disabled={formLocked}
                  className="rent-page__input"
                  required
                />
              </div>

              <div className="rent-page__group">
                <label>Tiền cọc (ETH)</label>
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  placeholder="Ví dụ: 1"
                  value={formData.securityDeposit}
                  onChange={(e) =>
                    handleInputChange("securityDeposit", e.target.value)
                  }
                  disabled={formLocked}
                  className="rent-page__input"
                />
              </div>

              <div className="rent-page__group">
                <label>Thời hạn thuê (tháng) *</label>
                <input
                  type="number"
                  min="1"
                  max={MAX_LEASE_MONTHS}
                  step="1"
                  value={formData.leaseMonths}
                  onChange={(e) => handleInputChange("leaseMonths", e.target.value)}
                  disabled={formLocked}
                  className="rent-page__input"
                  required
                />
              </div>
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
                disabled={formLocked}
                className="rent-page__input"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !ipfsReady}
              className="rent-page__submit"
            >
              {busy
                ? "Đang xử lý..."
                : mintedTokenId
                  ? "Tiếp tục niêm yết cho thuê"
                  : "Upload IPFS, mint NFT và niêm yết cho thuê"}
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
              ℹ️ NFT sẽ được contract Rental giữ trong thời gian rao thuê và cho
              thuê. Người thuê trả tiền cọc + tháng đầu khi bắt đầu hợp đồng, mỗi
              kỳ 30 ngày; tiền cọc được hoàn khi hết hạn hợp đồng.
            </p>
            <p>
              ℹ️ Hình ảnh và metadata sẽ công khai trên IPFS. Không upload thông
              tin riêng tư.
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="rent-page__success">
            <h2>Bất động sản đã đăng cho thuê: #{mintedTokenId}</h2>
            <p>
              {isLandlord
                ? "Bạn có thể upload thêm tài liệu cho bất động sản này."
                : "Ví hiện tại không phải chủ nhà nên không thể thêm tài liệu."}
            </p>
          </div>

          {documentsLoading && <p>Đang tải tài liệu...</p>}

          {!documentsLoading && (
            <>
              <DocumentList
                documents={documents}
                className="rent-page__doc-list"
              />

              {isLandlord && (
                <DocumentForm
                  tokenId={mintedTokenId}
                  onDocumentAdded={handleAddDocument}
                  disabled={!ipfsReady}
                />
              )}
            </>
          )}

          <div className="sell-page__actions">
            <button type="button" onClick={onBack} className="rent-page__back">
              Quay lại danh sách
            </button>
            <button type="button" onClick={resetAll}>
              Đăng tin cho thuê khác
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default RentPage;
