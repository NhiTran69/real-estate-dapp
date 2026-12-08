import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
import Card from "./Card";
import DocumentForm from "./DocumentForm";
import DocumentList from "./DocumentList";
import ContactAgentForm from "./ContactAgentForm";
import RentalPanel, { loadRentalInfo } from "./RentalPanel";
import IPFSImage from "./IPFSImage";
import EscrowStepper from "./EscrowStepper";
import PropertyHistory from "./PropertyHistory";
import { getIPFSUrl } from "../utils/ipfs";
import useIPFSStatus from "../utils/useIPFSStatus";
import { formatPropertyPrice, isRentProperty } from "../utils/propertyPrice";

const ZERO_ADDRESS = ethers.constants.AddressZero.toLowerCase();

function Home({
  properties,
  selectedProperty,
  onSelectProperty,
  onClose,
  escrow,
  realEstate,
  rental = null,
  account,
  onRefreshProperties,
}) {
  const [escrowData, setEscrowData] = useState(null);
  const [transactionStatus, setTransactionStatus] = useState("");
  const [transactionStatusType, setTransactionStatusType] = useState("info");
  const [depositAmount, setDepositAmount] = useState("");
  const [documents, setDocuments] = useState([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [currentOwner, setCurrentOwner] = useState("");
  // Trạng thái cho thuê on-chain (null nếu token không được niêm yết cho thuê).
  const [rentalInfo, setRentalInfo] = useState(null);
  // Tăng sau mỗi lần đọc lại dữ liệu on-chain để timeline lịch sử tải lại.
  const [historyKey, setHistoryKey] = useState(0);

  const reloadRentalInfo = useCallback(async () => {
    if (!rental || !selectedProperty) {
      setRentalInfo(null);
      return;
    }
    try {
      setRentalInfo(await loadRentalInfo(rental, selectedProperty.id));
      setHistoryKey((key) => key + 1);
    } catch (error) {
      console.error("Không thể đọc trạng thái cho thuê:", error);
      setRentalInfo(null);
    }
  }, [rental, selectedProperty]);

  useEffect(() => {
    reloadRentalInfo();
  }, [reloadRentalInfo, account]);
  const { configured: ipfsReady } = useIPFSStatus();

  // Đóng popup chi tiết bằng phím Escape (trừ khi đang mở form liên hệ).
  useEffect(() => {
    if (!selectedProperty || contactOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedProperty, contactOpen, onClose]);

  const showStatus = (message, type = "info") => {
    setTransactionStatus(message);
    setTransactionStatusType(type);
  };

  const describeTransactionError = (error, fallback) => {
    if (!error) return fallback;
    if (error.code === 4001 || error.code === "ACTION_REJECTED") {
      return "Bạn đã từ chối giao dịch trong MetaMask. Không có thay đổi nào được ghi nhận.";
    }
    if (error.code === "INSUFFICIENT_FUNDS") {
      return "Ví không đủ ETH để trả giá trị giao dịch và phí gas.";
    }
    if (error.code === "NETWORK_ERROR") {
      return "Lỗi kết nối mạng. Vui lòng kiểm tra MetaMask và thử lại.";
    }
    if (error.reason) {
      return `Smart contract từ chối: ${error.reason}`;
    }
    if (error.data?.message) {
      return `Smart contract từ chối: ${error.data.message}`;
    }
    if (error.code === "CALL_EXCEPTION" || error.code === "UNPREDICTABLE_GAS_LIMIT") {
      return `Giao dịch sẽ bị revert: ${error.message}`;
    }
    return error.message || fallback;
  };

  const readEscrowData = useCallback(async () => {
    if (!escrow || !selectedProperty) {
      return null;
    }

    const tokenId = selectedProperty.id;
    const [
      listed,
      purchasePrice,
      escrowAmount,
      buyer,
      inspectionPassed,
      buyerDeposit,
      paymentCompleted,
      sellerOf,
      inspector,
      saleCompleted,
      completedBuyer,
      completedSeller,
      cancellationReason,
      escrowDeadline,
      latestBlock,
    ] = await Promise.all([
      escrow.isListed(tokenId),
      escrow.purchasePrice(tokenId),
      escrow.escrowAmount(tokenId),
      escrow.buyer(tokenId),
      escrow.inspectionPassed(tokenId),
      escrow.buyerDeposit(tokenId),
      escrow.paymentCompleted(tokenId),
      escrow.sellerOf(tokenId),
      escrow.inspector(),
      escrow.saleCompleted(tokenId),
      escrow.completedBuyer(tokenId),
      escrow.completedSeller(tokenId),
      escrow.cancellationReason(tokenId),
      escrow.escrowDeadline(tokenId),
      escrow.provider?.getBlock ? escrow.provider.getBlock("latest") : null,
    ]);
    const sellerApproved = await escrow.approval(tokenId, sellerOf);

    return {
      listed,
      purchasePrice: ethers.utils.formatEther(purchasePrice),
      purchasePriceWei: purchasePrice,
      escrowAmount: ethers.utils.formatEther(escrowAmount),
      escrowAmountWei: escrowAmount,
      buyer,
      inspectionPassed,
      buyerDeposit,
      buyerDepositFormatted: ethers.utils.formatEther(buyerDeposit),
      paymentCompleted,
      seller: sellerOf,
      inspector,
      sellerApproved,
      saleCompleted,
      completedBuyer,
      completedSeller,
      cancellationReason: Number(cancellationReason),
      escrowDeadline: Number(escrowDeadline),
      // Dùng thời gian của block mới nhất (khớp với contract, kể cả khi tua
      // thời gian trên Hardhat); không có provider thì dùng giờ máy.
      chainNow: latestBlock?.timestamp ?? Math.floor(Date.now() / 1000),
    };
  }, [escrow, selectedProperty]);

  const loadEscrowData = useCallback(async () => {
    if (!escrow || !selectedProperty) {
      setEscrowData(null);
      return;
    }

    try {
      const data = await readEscrowData();
      setEscrowData(data);
      setHistoryKey((key) => key + 1);
    } catch (error) {
      console.error("Error loading escrow data:", error);
      showStatus(
        describeTransactionError(error, "Không thể tải dữ liệu escrow."),
        "error"
      );
    }
  }, [escrow, selectedProperty, readEscrowData]);

  useEffect(() => {
    setTransactionStatus("");
    setTransactionStatusType("info");
    setDepositAmount("");
    setUploadStatus("");
    loadEscrowData();
  }, [loadEscrowData, account]);

  const fetchDocuments = useCallback(
    async (tokenId) => {
      if (!realEstate) {
        setDocuments([]);
        return;
      }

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
        console.error("Lỗi tải tài liệu:", error);
        setDocuments([]);
        setUploadStatus(
          `Không thể đọc tài liệu on-chain: ${
            error.reason || error.message
          }`
        );
      } finally {
        setDocumentsLoading(false);
      }
    },
    [realEstate]
  );

  useEffect(() => {
    if (selectedProperty) {
      fetchDocuments(selectedProperty.id);
    } else {
      setDocuments([]);
    }
  }, [selectedProperty, fetchDocuments, account]);

  useEffect(() => {
    const loadOwner = async () => {
      if (!realEstate || !selectedProperty) {
        setCurrentOwner("");
        return;
      }
      try {
        setCurrentOwner(await realEstate.ownerOf(selectedProperty.id));
      } catch (error) {
        console.error("Không thể đọc chủ sở hữu NFT:", error);
        setCurrentOwner("");
      }
    };
    loadOwner();
  }, [realEstate, selectedProperty, account, escrowData?.listed, rentalInfo?.status]);

  /**
   * Nhận payload đã upload IPFS từ DocumentForm và ghi on-chain đúng một lần.
   * Chỉ resolve thành công sau khi transaction được xác nhận và đọc lại được.
   */
  const handleAddDocument = async (payload) => {
    if (!realEstate || !selectedProperty) {
      throw new Error("Chưa khởi tạo hợp đồng RealEstate.");
    }
    if (Number(payload.tokenId) !== Number(selectedProperty.id)) {
      throw new Error("TokenId của tài liệu không khớp bất động sản đang chọn.");
    }
    if (!payload.fileCid || !payload.metadataCid) {
      throw new Error("Thiếu CID file hoặc metadata sau khi upload IPFS.");
    }

    try {
      setUploadStatus("Đang gửi giao dịch addDocument...");
      const countBefore = await realEstate.propertyDocumentCount(
        selectedProperty.id
      );

      const transaction =
        rentalInfo && isRentalLandlord
          ? await rental.addPropertyDocument(
              selectedProperty.id,
              payload.fileCid,
              payload.metadataCid,
              payload.name,
              payload.description || "",
              payload.fileType || "application/octet-stream",
              payload.fileSize || 0
            )
          : escrowData?.listed && isCurrentSeller
          ? await escrow.addPropertyDocument(
              selectedProperty.id,
              payload.fileCid,
              payload.metadataCid,
              payload.name,
              payload.description || "",
              payload.fileType || "application/octet-stream",
              payload.fileSize || 0
            )
          : await realEstate.addDocument(
              selectedProperty.id,
              payload.fileCid,
              payload.metadataCid,
              payload.name,
              payload.description || "",
              payload.fileType || "application/octet-stream",
              payload.fileSize || 0
            );

      setUploadStatus(`Đang chờ xác nhận giao dịch ${transaction.hash}...`);
      const receipt = await transaction.wait();
      if (receipt.status !== 1) {
        throw new Error("Transaction addDocument thất bại trên blockchain.");
      }

      const countAfter = await realEstate.propertyDocumentCount(
        selectedProperty.id
      );
      if (!countAfter.gt(countBefore)) {
        throw new Error(
          "Blockchain chưa ghi nhận tài liệu mới (số lượng tài liệu không tăng)."
        );
      }

      await fetchDocuments(selectedProperty.id);
      setHistoryKey((key) => key + 1);
      setUploadStatus(`Đã lưu tài liệu "${payload.name}" on-chain thành công.`);
      return true;
    } catch (error) {
      console.error("Lỗi thêm tài liệu:", error);
      const message = describeTransactionError(
        error,
        "Lưu tài liệu on-chain thất bại."
      );
      setUploadStatus(message);
      throw new Error(message);
    }
  };

  const waitForSuccessfulTransaction = async (transaction) => {
    const receipt = await transaction.wait();
    if (!receipt || receipt.status !== 1) {
      throw new Error(
        `Giao dịch thất bại trên blockchain (hash: ${transaction.hash}).`
      );
    }
    return receipt;
  };

  const ensureNativeBalance = async (value) => {
    const balance = await escrow.provider.getBalance(account);
    const feeData = await escrow.provider.getFeeData();
    const gasPrice = feeData.gasPrice || feeData.maxFeePerGas;
    const gasLimit = await escrow.estimateGas.depositEarnest(
      selectedProperty.id,
      { value }
    );
    const estimatedFee = gasPrice
      ? gasLimit.mul(gasPrice)
      : ethers.constants.Zero;

    if (balance.lt(value.add(estimatedFee))) {
      throw new Error(
        `Không đủ ETH để trả tiền và phí gas. Cần khoảng ${ethers.utils.formatEther(
          value.add(estimatedFee)
        )} ETH, hiện có ${ethers.utils.formatEther(balance)} ETH.`
      );
    }
  };

  const verifyDepositState = async (expectedDeposit) => {
    const tokenId = selectedProperty.id;
    const [buyer, buyerDeposit] = await Promise.all([
      escrow.buyer(tokenId),
      escrow.buyerDeposit(tokenId),
    ]);

    if (
      buyer.toLowerCase() !== account.toLowerCase() ||
      !buyerDeposit.eq(expectedDeposit)
    ) {
      throw new Error("Blockchain chưa ghi nhận khoản thanh toán.");
    }
  };

  const verifyApprovalState = async () => {
    const approved = await escrow.approval(
      selectedProperty.id,
      escrowData.seller
    );
    if (!approved) {
      throw new Error("Blockchain chưa ghi nhận seller approve.");
    }
  };

  const verifyInspectionState = async () => {
    if (!(await escrow.inspectionPassed(selectedProperty.id))) {
      throw new Error("Blockchain chưa ghi nhận inspection thành công.");
    }
  };

  const verifyFinalizedState = async () => {
    if (!(await escrow.saleCompleted(selectedProperty.id))) {
      throw new Error("Blockchain chưa ghi nhận finalize thành công.");
    }
  };

  const verifyCancelledState = async () => {
    const [listed, reason] = await Promise.all([
      escrow.isListed(selectedProperty.id),
      escrow.cancellationReason(selectedProperty.id),
    ]);
    if (listed || Number(reason) === 0) {
      throw new Error("Blockchain chưa ghi nhận hủy giao dịch.");
    }
  };

  const handleDeposit = async (value, successMessage) => {
    try {
      setBusy(true);
      showStatus("Đang kiểm tra số dư và gửi giao dịch...");
      await ensureNativeBalance(value);
      const transaction = await escrow.depositEarnest(
        selectedProperty.id,
        { value }
      );
      showStatus(`Đang chờ xác nhận giao dịch ${transaction.hash}...`);
      await waitForSuccessfulTransaction(transaction);
      await verifyDepositState(escrowData.buyerDeposit.add(value));
      await loadEscrowData();
      showStatus(successMessage, "success");
      return true;
    } catch (error) {
      setBusy(false);
      showStatus(
        describeTransactionError(error, "Giao dịch đặt cọc thất bại."),
        "error"
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleBuy = async () => {
    try {
      setBusy(true);
      showStatus("Đang gửi giao dịch mua...");
      const amount = ethers.utils.parseEther(escrowData.purchasePrice);
      await ensureNativeBalance(amount);
      const transaction = await escrow.depositEarnest(
        selectedProperty.id,
        { value: amount }
      );
      showStatus("Đang chờ xác nhận giao dịch...");
      await waitForSuccessfulTransaction(transaction);
      await verifyDepositState(amount);
      await loadEscrowData();
      showStatus(
        "Đã thanh toán đủ giá. Vui lòng chờ seller approve và inspector kiểm định.",
        "success"
      );
    } catch (error) {
      showStatus(
        describeTransactionError(error, "Giao dịch mua thất bại."),
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDepositFromInput = async () => {
    if (!escrowData) return;
    if (!depositAmount || Number(depositAmount) <= 0) {
      showStatus("Nhập số ETH muốn đặt cọc.", "error");
      return;
    }

    let amount;
    try {
      amount = ethers.utils.parseEther(depositAmount);
    } catch (error) {
      showStatus("Số tiền deposit không hợp lệ.", "error");
      return;
    }

    const remaining = escrowData.purchasePriceWei.sub(
      escrowData.buyerDeposit
    );
    if (amount.gt(remaining)) {
      showStatus(
        `Deposit không được vượt quá số tiền còn lại (${ethers.utils.formatEther(
          remaining
        )} ETH).`,
        "error"
      );
      return;
    }

    const succeeded = await handleDeposit(
      amount,
      `Đã nạp ${depositAmount} ETH. Tổng cọc hiện tại: ${ethers.utils.formatEther(
        escrowData.buyerDeposit.add(amount)
      )} ETH.`
    );
    if (succeeded) {
      setDepositAmount("");
    }
  };

  const handlePayRemaining = async () => {
    if (!escrowData) return;
    if (escrowData.paymentCompleted) {
      showStatus("Đã thanh toán đủ giá property.", "info");
      return;
    }

    const remaining = escrowData.purchasePriceWei.gt(escrowData.buyerDeposit)
      ? escrowData.purchasePriceWei.sub(escrowData.buyerDeposit)
      : ethers.constants.Zero;

    if (remaining.isZero()) {
      showStatus("Đã thanh toán đủ giá property.", "info");
      return;
    }

    const paymentSucceeded = await handleDeposit(
      remaining,
      `Đã thanh toán phần còn lại (${ethers.utils.formatEther(
        remaining
      )} ETH).`
    );

    if (!paymentSucceeded) {
      // Không tự động cancelSale: contract chỉ cho hủy khi seller chưa approve
      // và inspection chưa đạt. Giữ nguyên trạng thái để buyer thử lại.
      setTransactionStatus((current) =>
        current
          ? `${current} Giao dịch giữ nguyên trạng thái; bạn có thể thử thanh toán lại.`
          : "Thanh toán phần còn lại thất bại. Giao dịch giữ nguyên trạng thái; bạn có thể thử thanh toán lại."
      );
      setTransactionStatusType("error");
    }
  };

  const handleApprove = async () => {
    try {
      setBusy(true);
      showStatus("Đang gửi approve...");
      const transaction = await escrow.approveSale(selectedProperty.id);
      await waitForSuccessfulTransaction(transaction);
      await verifyApprovalState();
      await loadEscrowData();
      showStatus("Seller đã approve giao dịch.", "success");
    } catch (error) {
      showStatus(
        describeTransactionError(error, "Approve thất bại."),
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleInspection = async () => {
    try {
      setBusy(true);
      showStatus("Đang cập nhật inspection...");
      const transaction = await escrow.updateInspectionStatus(
        selectedProperty.id,
        true
      );
      await waitForSuccessfulTransaction(transaction);
      await verifyInspectionState();
      await loadEscrowData();
      showStatus("Inspection đã đạt.", "success");
    } catch (error) {
      showStatus(
        describeTransactionError(error, "Inspection thất bại."),
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async () => {
    try {
      setBusy(true);
      showStatus("Đang hoàn tất giao dịch...");
      const transaction = await escrow.finalizeSale(selectedProperty.id);
      await waitForSuccessfulTransaction(transaction);
      await verifyFinalizedState();
      await loadEscrowData();
      if (onRefreshProperties) {
        await onRefreshProperties();
      }
      showStatus(
        "Giao dịch đã hoàn tất: NFT đã chuyển cho buyer. Tiền bán đã được ghi nhận cho seller, seller bấm \"Rút tiền\" để nhận về ví.",
        "success"
      );
    } catch (error) {
      showStatus(
        describeTransactionError(error, "Không thể hoàn tất giao dịch."),
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async ({ askForConfirmation = false } = {}) => {
    if (!escrowData) return false;

    const canCancel =
      escrowData.listed &&
      !escrowData.inspectionPassed &&
      !escrowData.sellerApproved &&
      (isCurrentBuyer || isCurrentSeller || isCurrentInspector);

    if (!canCancel) {
      showStatus(
        "Contract không cho phép hủy giao dịch ở trạng thái hiện tại (đã approve hoặc inspection đã đạt).",
        "error"
      );
      return false;
    }

    if (
      askForConfirmation &&
      !window.confirm(
        "Bạn chắc chắn muốn hủy giao dịch? Toàn bộ tiền cọc đã nạp sẽ được ghi nhận để buyer rút lại."
      )
    ) {
      showStatus("Bạn đã bỏ qua việc hủy giao dịch.", "info");
      return false;
    }

    const refundAmount = escrowData.buyerDepositFormatted;
    try {
      setBusy(true);
      showStatus("Đang hủy giao dịch...");
      const transaction = await escrow.cancelSale(selectedProperty.id);
      await waitForSuccessfulTransaction(transaction);
      await verifyCancelledState();
      await loadEscrowData();
      if (onRefreshProperties) {
        await onRefreshProperties();
      }
      showStatus(
        Number(refundAmount) > 0
          ? `Đã hủy giao dịch. ${refundAmount} ETH tiền cọc đã được ghi nhận để buyer rút lại (nút "Rút tiền").`
          : "Đã hủy giao dịch.",
        "success"
      );
      return true;
    } catch (error) {
      showStatus(
        describeTransactionError(error, "Không thể hủy giao dịch."),
        "error"
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCancelExpired = async () => {
    if (
      !window.confirm(
        "Giao dịch đã quá hạn ký quỹ. Hủy để hoàn toàn bộ tiền cọc cho buyer và trả NFT về seller?"
      )
    ) {
      return;
    }
    const refundAmount = escrowData.buyerDepositFormatted;
    try {
      setBusy(true);
      showStatus("Đang hủy giao dịch quá hạn...");
      const transaction = await escrow.cancelExpiredSale(selectedProperty.id);
      await waitForSuccessfulTransaction(transaction);
      await verifyCancelledState();
      await loadEscrowData();
      if (onRefreshProperties) {
        await onRefreshProperties();
      }
      showStatus(
        `Đã hủy giao dịch quá hạn. ${refundAmount} ETH tiền cọc đã được ghi nhận để buyer rút lại (nút "Rút tiền").`,
        "success"
      );
    } catch (error) {
      showStatus(
        describeTransactionError(error, "Không thể hủy giao dịch quá hạn."),
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const hasBuyer =
    Boolean(escrowData?.buyer) &&
    escrowData.buyer.toLowerCase() !== ZERO_ADDRESS;
  const isCurrentBuyer =
    hasBuyer &&
    Boolean(account) &&
    escrowData.buyer.toLowerCase() === account.toLowerCase();
  const isCurrentSeller =
    Boolean(escrowData?.seller) &&
    Boolean(account) &&
    escrowData.seller.toLowerCase() === account.toLowerCase();
  const isCurrentInspector =
    Boolean(escrowData?.inspector) &&
    Boolean(account) &&
    escrowData.inspector.toLowerCase() === account.toLowerCase();
  const isRentalLandlord =
    Boolean(rentalInfo) &&
    Boolean(account) &&
    rentalInfo.landlord.toLowerCase() === account.toLowerCase();
  const isCurrentOwner =
    Boolean(currentOwner) &&
    Boolean(account) &&
    currentOwner.toLowerCase() === account.toLowerCase();
  const isCompletedBuyer =
    escrowData?.saleCompleted &&
    Boolean(account) &&
    escrowData.completedBuyer.toLowerCase() === account.toLowerCase();
  const isCompletedSeller =
    escrowData?.saleCompleted &&
    Boolean(account) &&
    escrowData.completedSeller.toLowerCase() === account.toLowerCase();
  const isCompletedInspector =
    escrowData?.saleCompleted &&
    Boolean(account) &&
    escrowData.inspector.toLowerCase() === account.toLowerCase();

  const hasRemainingBalance =
    escrowData &&
    escrowData.purchasePriceWei.gt(escrowData.buyerDeposit);
  const isListed = escrowData?.listed === true;
  const depositBelowEscrow =
    escrowData &&
    escrowData.escrowAmountWei.gt(escrowData.buyerDeposit);
  const displayPrice = isListed
    ? `${escrowData.purchasePrice} ETH`
    : formatPropertyPrice(selectedProperty);

  const isExpired =
    isListed &&
    escrowData.escrowDeadline > 0 &&
    escrowData.chainNow > escrowData.escrowDeadline;
  const canCancelExpired = isExpired && (isCurrentBuyer || isCurrentSeller);
  const remainingWei = escrowData
    ? escrowData.purchasePriceWei.gt(escrowData.buyerDeposit)
      ? escrowData.purchasePriceWei.sub(escrowData.buyerDeposit)
      : ethers.constants.Zero
    : null;

  const isRentalTenant =
    Boolean(rentalInfo) &&
    Boolean(account) &&
    rentalInfo.tenant.toLowerCase() === account.toLowerCase();
  const walletRoles = [
    isCurrentSeller && "Seller",
    isCurrentBuyer && "Buyer",
    isCurrentInspector && (isListed || escrowData?.saleCompleted) && "Inspector",
    isRentalLandlord && "Landlord",
    isRentalTenant && "Tenant",
  ].filter(Boolean);

  const canBuyerCancel =
    isListed &&
    isCurrentBuyer &&
    !escrowData.inspectionPassed &&
    !escrowData.sellerApproved;
  const canSellerCancel =
    isListed &&
    isCurrentSeller &&
    !escrowData.inspectionPassed &&
    !escrowData.sellerApproved;
  const canInspectorCancel =
    isListed &&
    hasBuyer &&
    isCurrentInspector &&
    !escrowData.inspectionPassed &&
    !escrowData.sellerApproved;

  return (
    <section className="cards__section" id="properties">
      <h3>Homes For You</h3>

      <hr />

      <div className="cards">
        {properties.length === 0 && (
          <p className="cards__empty">
            Chưa có bất động sản nào. Hãy kết nối ví hoặc đăng bán ở mục Sell.
          </p>
        )}
        {properties.map((property) => (
          <Card
            key={property.id}
            property={property}
            onSelect={onSelectProperty}
          />
        ))}
      </div>

      {selectedProperty && (
        <div className="home" onClick={onClose}>
          <div
            className="home__details"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="home__close"
              type="button"
              onClick={onClose}
              aria-label="Đóng"
            >
              ×
            </button>

            <div className="home__image">
              <IPFSImage
                src={selectedProperty.image}
                alt={selectedProperty.name}
                fallback={
                  <div className="home__image-placeholder">
                    Không có hình ảnh metadata
                  </div>
                }
              />
            </div>

            <div className="home__overview">
              <h1>{selectedProperty.name}</h1>
              {walletRoles.length > 0 && (
                <p className="role-badges">
                  Vai trò của bạn:{" "}
                  {walletRoles.map((role) => (
                    <span
                      key={role}
                      className={`role-badge role-badge--${role.toLowerCase()}`}
                    >
                      {role}
                    </span>
                  ))}
                </p>
              )}
              <h2>
                {escrowData ? displayPrice : "Đang tải giá..."}
              </h2>
              <p>{selectedProperty.address}</p>
              <p>{selectedProperty.description}</p>

              {isCurrentSeller && hasBuyer && (
                <p>
                  Buyer: <code>{escrowData.buyer}</code>
                </p>
              )}

              {escrowData && !isListed && !rentalInfo && (
                <p>
                  {escrowData.cancellationReason === 1
                    ? "Seller đã từ chối bán property này."
                    : escrowData.cancellationReason === 2
                      ? "Buyer đã hủy giao dịch property này."
                      : escrowData.cancellationReason === 3
                        ? "Inspector đã hủy giao dịch property này."
                        : escrowData.cancellationReason === 4
                          ? "Giao dịch đã bị hủy do quá hạn ký quỹ."
                        : escrowData.saleCompleted
                          ? "Giao dịch đã hoàn tất."
                          : isRentProperty(selectedProperty)
                            ? "Tin cho thuê: giá thuê tính bằng USD, không thanh toán qua Escrow. Hãy liên hệ agent."
                            : "Property này không còn được rao bán."}
                </p>
              )}

              {escrowData?.saleCompleted && isCompletedBuyer && (
                <p>Giao dịch thành công: bạn đã mua property này.</p>
              )}

              {escrowData?.saleCompleted && isCompletedSeller && (
                <p>Giao dịch thành công: bạn đã bán property này.</p>
              )}

              {escrowData?.saleCompleted && isCompletedInspector && (
                <p>
                  Giao dịch thành công: bạn đã hoàn tất giao dịch với vai trò
                  inspector.
                </p>
              )}

              {(isListed || escrowData?.saleCompleted) && (
                <EscrowStepper escrowData={escrowData} />
              )}

              {isListed && (
                <div className="escrow-summary">
                  <table className="cost-breakdown">
                    <caption>Bóc tách chi phí</caption>
                    <tbody>
                      <tr>
                        <th scope="row">Giá bán</th>
                        <td>{escrowData.purchasePrice} ETH</td>
                      </tr>
                      <tr>
                        <th scope="row">Cọc tối thiểu</th>
                        <td>{escrowData.escrowAmount} ETH</td>
                      </tr>
                      <tr>
                        <th scope="row">Đã cọc</th>
                        <td>{escrowData.buyerDepositFormatted} ETH</td>
                      </tr>
                      <tr className="cost-breakdown__total">
                        <th scope="row">Còn phải thanh toán</th>
                        <td>{ethers.utils.formatEther(remainingWei)} ETH</td>
                      </tr>
                    </tbody>
                  </table>
                  {escrowData.escrowDeadline > 0 && (
                    <p className={isExpired ? "escrow-deadline escrow-deadline--expired" : "escrow-deadline"}>
                      Hạn ký quỹ:{" "}
                      <strong>
                        {new Date(escrowData.escrowDeadline * 1000).toLocaleString("vi-VN")}
                      </strong>
                      {isExpired && " (đã quá hạn)"}
                    </p>
                  )}
                </div>
              )}

              {rentalInfo && (
                <RentalPanel
                  rental={rental}
                  tokenId={selectedProperty.id}
                  info={rentalInfo}
                  account={account}
                  onChanged={async (message) => {
                    await reloadRentalInfo();
                    if (onRefreshProperties) await onRefreshProperties();
                    if (message) showStatus(message, "success");
                  }}
                />
              )}

              {transactionStatus && (
                <p
                  className={`transaction-status transaction-status--${transactionStatusType}`}
                  role={transactionStatusType === "error" ? "alert" : "status"}
                >
                  {transactionStatus}
                </p>
              )}

              <ul>
                <li>{selectedProperty.bedrooms} bedrooms</li>
                <li>{selectedProperty.bathrooms} bathrooms</li>
                <li>{selectedProperty.area} sqft</li>
              </ul>

              {uploadStatus && <p className="document-status">{uploadStatus}</p>}

              <div className="documents-section">
                {documentsLoading && <p>Đang tải tài liệu...</p>}
                {!documentsLoading && (
                  <>
                    <DocumentList
                      documents={documents}
                      className="document-list"
                    />

                    {(isCurrentSeller || isCurrentOwner || isRentalLandlord) && (
                      <DocumentForm
                        tokenId={selectedProperty.id}
                        onDocumentAdded={handleAddDocument}
                        disabled={!ipfsReady || !realEstate}
                      />
                    )}
                  </>
                )}
              </div>

              <PropertyHistory
                realEstate={realEstate}
                escrow={escrow}
                rental={rental}
                tokenId={selectedProperty.id}
                refreshKey={historyKey}
              />

              <div className="home__actions">
                {isListed && !account && (
                  <p className="home__hint">
                    Bạn đang xem ở chế độ chỉ đọc. Kết nối ví MetaMask để đặt
                    cọc hoặc mua bất động sản này.
                  </p>
                )}

                {isListed && !hasBuyer && !isCurrentSeller && !isCurrentInspector && (
                  <>
                    <button
                      className="home__buy"
                      type="button"
                      onClick={handleBuy}
                      disabled={!escrow || !account || busy}
                    >
                      Buy (full price)
                    </button>

                    <input
                      className="home__deposit-input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={depositAmount}
                      onChange={(event) => setDepositAmount(event.target.value)}
                      placeholder="Deposit ETH"
                      aria-label="Deposit amount in ETH"
                      disabled={busy}
                    />

                    <button
                      className="home__buy"
                      type="button"
                      onClick={handleDepositFromInput}
                      disabled={!escrow || !account || busy}
                    >
                      Deposit
                    </button>
                  </>
                )}

                {isListed && isCurrentBuyer && hasRemainingBalance && (
                  <>
                    <input
                      className="home__deposit-input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={depositAmount}
                      onChange={(event) => setDepositAmount(event.target.value)}
                      placeholder="Thêm cọc ETH"
                      aria-label="Additional deposit amount in ETH"
                      disabled={busy}
                    />
                    <button
                      className="home__buy"
                      type="button"
                      onClick={handleDepositFromInput}
                      disabled={busy}
                    >
                      Add deposit
                    </button>
                  </>
                )}

                {isListed &&
                  isCurrentBuyer &&
                  hasRemainingBalance &&
                  !escrowData.paymentCompleted &&
                  escrowData.sellerApproved && (
                    <button
                      className="home__buy"
                      type="button"
                      onClick={handlePayRemaining}
                      disabled={busy}
                    >
                      Pay remaining
                    </button>
                  )}

                {isListed &&
                  isCurrentBuyer &&
                  hasRemainingBalance &&
                  !escrowData.sellerApproved && (
                    <p className="home__hint">
                      {depositBelowEscrow
                        ? "Bạn cần nạp thêm để đạt mức cọc tối thiểu trước khi seller approve."
                        : "Đã đủ mức cọc. Vui lòng chờ seller approve trước khi thanh toán phần còn lại."}
                    </p>
                  )}

                {isListed && hasBuyer && isCurrentInspector && (
                  <button
                    className="home__buy"
                    type="button"
                    onClick={handleInspection}
                    disabled={escrowData.inspectionPassed || busy}
                  >
                    {escrowData.inspectionPassed
                      ? "Inspection passed"
                      : "Mark inspection passed"}
                  </button>
                )}

                {isListed &&
                  hasBuyer &&
                  isCurrentSeller &&
                  escrowData.buyerDeposit.gte(escrowData.escrowAmountWei) &&
                  !escrowData.sellerApproved && (
                    <button
                      className="home__buy"
                      type="button"
                      onClick={handleApprove}
                      disabled={busy}
                    >
                      Approve as seller
                    </button>
                  )}

                {isListed &&
                  hasBuyer &&
                  isCurrentInspector &&
                  escrowData.inspectionPassed &&
                  escrowData.sellerApproved &&
                  escrowData.paymentCompleted && (
                    <button
                      className="home__buy"
                      type="button"
                      onClick={handleFinalize}
                      disabled={busy}
                    >
                      Finalize sale
                    </button>
                  )}

                {isListed &&
                  hasBuyer &&
                  isCurrentInspector &&
                  escrowData.inspectionPassed &&
                  escrowData.sellerApproved &&
                  !escrowData.paymentCompleted && (
                    <p className="home__hint">
                      Buyer chưa thanh toán đủ giá bán. Chỉ có thể finalize sau
                      khi buyer thanh toán phần còn lại.
                    </p>
                  )}

                {canCancelExpired && (
                  <button
                    className="home__buy home__buy--danger"
                    type="button"
                    onClick={handleCancelExpired}
                    disabled={busy}
                  >
                    Hủy quá hạn
                  </button>
                )}

                {canSellerCancel && (
                  <button
                    className="home__buy home__buy--danger"
                    type="button"
                    onClick={() => handleCancel({ askForConfirmation: true })}
                    disabled={busy}
                  >
                    {hasBuyer ? "Reject sale" : "Cancel listing"}
                  </button>
                )}

                {canBuyerCancel && (
                  <button
                    className="home__buy home__buy--danger"
                    type="button"
                    onClick={() => handleCancel({ askForConfirmation: true })}
                    disabled={busy}
                  >
                    Cancel as buyer
                  </button>
                )}

                {canInspectorCancel && (
                  <button
                    className="home__buy home__buy--danger"
                    type="button"
                    onClick={() => handleCancel({ askForConfirmation: true })}
                    disabled={busy}
                  >
                    Inspector reject
                  </button>
                )}

                <button
                  className="home__contact"
                  type="button"
                  onClick={() => setContactOpen(true)}
                >
                  Contact agent
                </button>
              </div>
            </div>
          </div>

          {contactOpen && (
            <ContactAgentForm
              property={selectedProperty}
              account={account}
              onClose={() => setContactOpen(false)}
            />
          )}
        </div>
      )}
    </section>
  );
}

export default Home;
