import { useEffect, useRef, useState } from "react";
import { ethers } from "ethers";
import {
  uploadFileToIPFS,
  uploadJSONToIPFS,
  isIPFSConfigured,
  fetchIPFSStatus,
  getMaxFileSizeBytes,
} from "../utils/ipfs";

const INITIAL_FORM = {
  name: "",
  city: "",
  address: "",
  description: "",
  price: "",
  escrowAmount: "",
  bedrooms: "",
  bathrooms: "",
  area: "",
};

/**
 * Trang Sell: upload ảnh + metadata lên IPFS, mint NFT, approve Escrow,
 * sau đó gọi list() on-chain. Chỉ hiển thị thành công khi cả 3 bước on-chain
 * (mint, approve, list) đã được xác nhận.
 */
function SellPage({ realEstate, escrow, account, onBack, onPropertyListed }) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [imageFile, setImageFile] = useState(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState(null);
  const [mintedTokenId, setMintedTokenId] = useState(null);
  const [listed, setListed] = useState(false);
  const [ipfsStatus, setIpfsStatus] = useState(() => ({
    loading: !isIPFSConfigured(),
    configured: isIPFSConfigured(),
    unreachable: false,
    error: "",
  }));
  const fileInputRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetchIPFSStatus().then((next) => {
      if (!active) return;
      setIpfsStatus({
        loading: false,
        configured: Boolean(next?.configured),
        unreachable: Boolean(next?.unreachable),
        error: next?.error || "",
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setError("");
    setStatus("");
    if (!mintedTokenId) {
      // Dữ liệu IPFS cũ không còn khớp form mới; lần submit sau sẽ tạo lại.
      setPrepared(null);
    }
  };

  const validate = () => {
    if (!form.name.trim()) return "Vui lòng nhập tên bất động sản.";
    if (!form.city.trim()) return "Vui lòng nhập thành phố.";
    if (!form.address.trim()) return "Vui lòng nhập địa chỉ.";

    const priceNum = Number(form.price);
    if (!form.price || !Number.isFinite(priceNum) || priceNum <= 0) {
      return "Giá bán phải lớn hơn 0.";
    }
    let priceWei;
    try {
      priceWei = ethers.utils.parseEther(String(form.price).trim());
      if (priceWei.lte(0)) return "Giá bán phải lớn hơn 0.";
    } catch {
      return "Giá bán không hợp lệ (tối đa 18 chữ số thập phân).";
    }

    const escrowNum = Number(form.escrowAmount);
    if (!form.escrowAmount || !Number.isFinite(escrowNum) || escrowNum <= 0) {
      return "Tiền cọc tối thiểu phải lớn hơn 0.";
    }
    let escrowWei;
    try {
      escrowWei = ethers.utils.parseEther(String(form.escrowAmount).trim());
      if (escrowWei.lte(0)) return "Tiền cọc tối thiểu phải lớn hơn 0.";
    } catch {
      return "Tiền cọc không hợp lệ (tối đa 18 chữ số thập phân).";
    }

    if (escrowWei.gt(priceWei)) {
      return "Tiền cọc không được lớn hơn giá bán.";
    }

    const areaNum = Number(form.area);
    if (!form.area || !Number.isFinite(areaNum) || areaNum <= 0) {
      return "Diện tích phải lớn hơn 0.";
    }

    if (form.bedrooms !== "") {
      const beds = Number(form.bedrooms);
      if (!Number.isFinite(beds) || beds < 0 || !Number.isInteger(beds)) {
        return "Số phòng ngủ không hợp lệ.";
      }
    }
    if (form.bathrooms !== "") {
      const baths = Number(form.bathrooms);
      if (!Number.isFinite(baths) || baths < 0 || !Number.isInteger(baths)) {
        return "Số phòng tắm không hợp lệ.";
      }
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
    if (transferEvent) {
      return transferEvent.args.tokenId.toString();
    }
    return null;
  };

  const approveAndList = async (tokenId, price, escrowAmount) => {
    if (await escrow.isListed(tokenId)) {
      return true;
    }

    const escrowAddress = escrow.address;
    const approvedAddress = await realEstate.getApproved(tokenId);
    if (approvedAddress.toLowerCase() !== escrowAddress.toLowerCase()) {
      setStatus("Đang approve NFT cho Escrow...");
      const approveTx = await realEstate.approve(escrowAddress, tokenId);
      const approveReceipt = await approveTx.wait();
      if (approveReceipt.status !== 1) {
        throw new Error("Transaction approve NFT thất bại.");
      }
    }

    setStatus("Đang niêm yết bất động sản on-chain...");
    const listTx = await escrow.list(
      tokenId,
      ethers.utils.parseEther(price),
      ethers.utils.parseEther(escrowAmount)
    );
    const listReceipt = await listTx.wait();
    if (listReceipt.status !== 1) {
      throw new Error("Transaction list() thất bại.");
    }

    const [isListed, sellerOf, onChainPrice] = await Promise.all([
      escrow.isListed(tokenId),
      escrow.sellerOf(tokenId),
      escrow.purchasePrice(tokenId),
    ]);

    if (
      !isListed ||
      sellerOf.toLowerCase() !== account.toLowerCase() ||
      !onChainPrice.eq(ethers.utils.parseEther(price))
    ) {
      throw new Error("Blockchain chưa ghi nhận listing đúng thông tin.");
    }

    return true;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setStatus("");

    if (!realEstate || !escrow || !account) {
      setError("Vui lòng kết nối ví và đảm bảo contract đã được cấu hình.");
      return;
    }
    const ipfsReady = ipfsStatus.configured || isIPFSConfigured();
    if (!ipfsReady) {
      setError(
        ipfsStatus.unreachable
          ? "Không thể kết nối đến backend IPFS server. Hãy khởi động server (npm run server hoặc npm run dev) rồi thử lại."
          : "Chưa cấu hình Pinata trên server. Vui lòng thiết lập PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env."
      );
      return;
    }

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    let latestPrepared = prepared;
    let latestTokenId = mintedTokenId;
    try {
      let currentPrepared = latestPrepared;

      // Bước 1: upload IPFS (chỉ một lần cho mỗi bộ dữ liệu).
      if (!currentPrepared) {
        let image = { cid: "", url: "" };
        if (imageFile) {
          setStatus("Đang upload hình ảnh lên IPFS...");
          image = await uploadFileToIPFS(imageFile);
        }

        const metadata = {
          name: form.name.trim(),
          description: form.description.trim(),
          address: form.address.trim(),
          city: form.city.trim(),
          price: String(form.price).trim(),
          escrowAmount: String(form.escrowAmount).trim(),
          bedrooms: Number(form.bedrooms) || 0,
          bathrooms: Number(form.bathrooms) || 0,
          area: Number(form.area) || 0,
          image: image.cid ? `ipfs://${image.cid}` : "",
          listingType: "sale",
          owner: account,
          createdAt: new Date().toISOString(),
          dataVisibility: "public-ipfs",
        };

        setStatus("Đang upload metadata lên IPFS...");
        const metadataResult = await uploadJSONToIPFS(metadata);
        if (!metadataResult.cid) {
          throw new Error("Không nhận được metadata CID hợp lệ từ IPFS.");
        }

        currentPrepared = {
          imageCid: image.cid,
          imageUrl: image.url,
          metadataCid: metadataResult.cid,
          tokenUri: `ipfs://${metadataResult.cid}`,
          price: String(form.price).trim(),
          escrowAmount: String(form.escrowAmount).trim(),
        };
        latestPrepared = currentPrepared;
        setPrepared(currentPrepared);
      }

      // Bước 2: mint NFT nếu chưa mint.
      let tokenId = latestTokenId;
      if (!tokenId) {
        setStatus("Đang mint NFT lên blockchain...");
        const mintTx = await realEstate.mint(currentPrepared.tokenUri);
        const mintReceipt = await mintTx.wait();
        if (mintReceipt.status !== 1) {
          throw new Error("Transaction mint NFT thất bại.");
        }

        tokenId = findMintedTokenId(mintReceipt);
        if (!tokenId) {
          throw new Error(
            "Mint thành công nhưng không đọc được tokenId từ event Transfer."
          );
        }
        latestTokenId = tokenId;
        setMintedTokenId(tokenId);
      }

      // Bước 3: approve + list.
      await approveAndList(
        tokenId,
        currentPrepared.price,
        currentPrepared.escrowAmount
      );

      setListed(true);
      setStatus(
        `Đăng bán thành công! Bất động sản là token #${tokenId}, đã được niêm yết trên Escrow.`
      );
      if (onPropertyListed) {
        await onPropertyListed();
      }
    } catch (submitError) {
      console.error("Lỗi đăng bán:", submitError);
      const prefix = latestTokenId
        ? `NFT #${latestTokenId} đã mint nhưng chưa niêm yết thành công. Bấm "Tiếp tục" để thử approve/list lại (không mint lặp). `
        : latestPrepared
          ? "Ảnh/metadata đã upload IPFS nhưng chưa mint thành công. Bấm \"Tiếp tục\" để thử lại (không upload lặp). "
          : "";
      setError(
        `${prefix}${
          submitError.reason ||
          submitError.data?.message ||
          submitError.message ||
          "Đăng bán thất bại."
        }`
      );
    } finally {
      setBusy(false);
    }
  };

  const resetAll = () => {
    setForm(INITIAL_FORM);
    setImageFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setPrepared(null);
    setMintedTokenId(null);
    setListed(false);
    setStatus("");
    setError("");
  };

  if (!realEstate || !escrow || !account) {
    return (
      <div className="sell-page">
        <div className="rent-page__error">
          Vui lòng kết nối ví và đảm bảo RealEstate + Escrow đã được cấu hình
          trước khi đăng bán.
        </div>
      </div>
    );
  }

  if (listed) {
    return (
      <div className="sell-page">
        <div className="rent-page__header">
          <h1>Đăng bán thành công</h1>
        </div>
        <div className="rent-page__success">
          <h2>Bất động sản #{mintedTokenId} đã được niêm yết</h2>
          <p>{status}</p>
          <p>
            NFT đang được giữ bởi Escrow. Giá bán và tiền cọc đã được ghi nhận
            on-chain.
          </p>
          <div className="sell-page__actions">
            <button type="button" onClick={onBack}>
              Xem danh sách bất động sản
            </button>
            <button type="button" onClick={resetAll}>
              Đăng bán bất động sản khác
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sell-page">
      <div className="rent-page__header">
        <h1
          onClick={onBack}
          style={{ cursor: "pointer", display: "inline-block" }}
        >
          ← Quay lại
        </h1>
        <h1>Đăng bán bất động sản</h1>
      </div>

      {status && <p className="rent-page__status">{status}</p>}
      {error && (
        <p className="rent-page__error" role="alert">
          {error}
        </p>
      )}

      {prepared && (
        <div className="sell-page__progress">
          <p>Tiến trình đã lưu (có thể tiếp tục mà không upload lặp):</p>
          <ul>
            <li>Metadata CID: {prepared.metadataCid}</li>
            {prepared.imageCid && <li>Ảnh CID: {prepared.imageCid}</li>}
            {mintedTokenId && <li>NFT đã mint: token #{mintedTokenId}</li>}
          </ul>
        </div>
      )}

      <form className="rent-page__form" onSubmit={handleSubmit}>
        <div className="rent-page__group">
          <label>Tên bất động sản *</label>
          <input
            type="text"
            value={form.name}
            onChange={(event) => updateField("name", event.target.value)}
            disabled={busy || Boolean(mintedTokenId)}
            className="rent-page__input"
            placeholder="Ví dụ: Căn hộ Sunrise City"
            required
          />
        </div>

        <div className="rent-page__group">
          <label>Thành phố *</label>
          <input
            type="text"
            value={form.city}
            onChange={(event) => updateField("city", event.target.value)}
            disabled={busy || Boolean(mintedTokenId)}
            className="rent-page__input"
            placeholder="Ví dụ: Ho Chi Minh City"
            required
          />
        </div>

        <div className="rent-page__group">
          <label>Địa chỉ chi tiết *</label>
          <input
            type="text"
            value={form.address}
            onChange={(event) => updateField("address", event.target.value)}
            disabled={busy || Boolean(mintedTokenId)}
            className="rent-page__input"
            placeholder="Ví dụ: 88 Nguyen Hue, District 1"
            required
          />
        </div>

        <div className="rent-page__group">
          <label>Mô tả</label>
          <textarea
            value={form.description}
            onChange={(event) => updateField("description", event.target.value)}
            disabled={busy || Boolean(mintedTokenId)}
            className="rent-page__textarea"
            placeholder="Mô tả chi tiết bất động sản..."
          />
        </div>

        <div className="sell-page__grid">
          <div className="rent-page__group">
            <label>Giá bán (ETH) *</label>
            <input
              type="number"
              min="0"
              step="0.0001"
              value={form.price}
              onChange={(event) => updateField("price", event.target.value)}
              disabled={busy || Boolean(mintedTokenId)}
              className="rent-page__input"
              required
            />
          </div>

          <div className="rent-page__group">
            <label>Tiền cọc tối thiểu (ETH) *</label>
            <input
              type="number"
              min="0"
              step="0.0001"
              value={form.escrowAmount}
              onChange={(event) =>
                updateField("escrowAmount", event.target.value)
              }
              disabled={busy || Boolean(mintedTokenId)}
              className="rent-page__input"
              required
            />
          </div>
        </div>

        <div className="sell-page__grid">
          <div className="rent-page__group">
            <label>Phòng ngủ</label>
            <input
              type="number"
              min="0"
              step="1"
              value={form.bedrooms}
              onChange={(event) => updateField("bedrooms", event.target.value)}
              disabled={busy || Boolean(mintedTokenId)}
              className="rent-page__input"
            />
          </div>

          <div className="rent-page__group">
            <label>Phòng tắm</label>
            <input
              type="number"
              min="0"
              step="1"
              value={form.bathrooms}
              onChange={(event) => updateField("bathrooms", event.target.value)}
              disabled={busy || Boolean(mintedTokenId)}
              className="rent-page__input"
            />
          </div>

          <div className="rent-page__group">
            <label>Diện tích (sqft) *</label>
            <input
              type="number"
              min="0"
              step="1"
              value={form.area}
              onChange={(event) => updateField("area", event.target.value)}
              disabled={busy || Boolean(mintedTokenId)}
              className="rent-page__input"
              required
            />
          </div>
        </div>

        <div className="rent-page__group">
          <label>Hình ảnh bất động sản</label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(event) => {
              setImageFile(event.target.files[0] || null);
              setError("");
              if (!mintedTokenId) {
                setPrepared(null);
              }
            }}
            disabled={busy || Boolean(mintedTokenId)}
            className="rent-page__input"
          />
        </div>

        <button
          type="submit"
          disabled={busy || ipfsStatus.loading || !ipfsStatus.configured}
          className="rent-page__submit"
        >
          {busy
            ? "Đang xử lý..."
            : ipfsStatus.loading
              ? "Đang kiểm tra kết nối IPFS..."
              : prepared || mintedTokenId
                ? "Tiếp tục đăng bán"
                : "Upload IPFS, mint NFT và niêm yết"}
        </button>
      </form>

      <div className="rent-page__note">
        {!ipfsStatus.loading && !ipfsStatus.configured && (
          <p>
            ⚠️{" "}
            {ipfsStatus.unreachable
              ? "Không thể kết nối đến backend IPFS server (/api/ipfs/status). Hãy chạy backend server (npm run server hoặc npm run dev)."
              : "Chưa cấu hình Pinata trên server. Chức năng Sell bị khóa để tránh tạo listing giả hoặc báo thành công khi chưa có CID. Thiết lập PINATA_JWT (hoặc PINATA_API_KEY và PINATA_SECRET_KEY) trong .env và khởi động lại backend."}
          </p>
        )}
        <p>
          ℹ️ Ảnh và metadata sẽ được công khai trên IPFS. Không upload giấy tờ
          riêng tư hoặc dữ liệu nhạy cảm.
        </p>
      </div>
    </div>
  );
}

export default SellPage;
