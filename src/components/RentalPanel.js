import { useState } from "react";
import { ethers } from "ethers";

export const RENTAL_STATUS = { None: 0, Listed: 1, Active: 2 };

const formatDate = (seconds) =>
  seconds ? new Date(seconds * 1000).toLocaleDateString("vi-VN") : "—";

const sameAddress = (a, b) =>
  Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();

const describeError = (error, fallback) => {
  if (!error) return fallback;
  if (error.code === 4001 || error.code === "ACTION_REJECTED") {
    return "Bạn đã từ chối giao dịch trong MetaMask. Không có thay đổi nào được ghi nhận.";
  }
  if (error.code === "INSUFFICIENT_FUNDS") {
    return "Ví không đủ ETH để trả giá trị giao dịch và phí gas.";
  }
  if (error.reason) return `Smart contract từ chối: ${error.reason}`;
  if (error.data?.message) return `Smart contract từ chối: ${error.data.message}`;
  return error.message || fallback;
};

/**
 * Đọc trạng thái cho thuê on-chain của một token. Trả về null nếu token
 * không được niêm yết cho thuê.
 */
export async function loadRentalInfo(rental, tokenId) {
  if (!rental) return null;
  const info = await rental.rentals(tokenId);
  const status = Number(info.status);
  if (status === RENTAL_STATUS.None) return null;

  const [nextPaymentDue, leaseEnd, overdue, block] = await Promise.all([
    rental.nextPaymentDue(tokenId),
    rental.leaseEnd(tokenId),
    rental.isOverdue(tokenId),
    rental.provider?.getBlock ? rental.provider.getBlock("latest") : null,
  ]);

  return {
    status,
    landlord: info.landlord,
    tenant: info.tenant,
    monthlyRentWei: info.monthlyRent,
    depositWei: info.securityDeposit,
    leaseMonths: Number(info.leaseMonths),
    paidMonths: Number(info.paidMonths),
    startTime: Number(info.startTime),
    nextPaymentDue: Number(nextPaymentDue),
    leaseEnd: Number(leaseEnd),
    overdue: Boolean(overdue),
    // Dùng thời gian của blockchain (có thể khác giờ máy khi test local).
    chainTime: block?.timestamp ?? Math.floor(Date.now() / 1000),
  };
}

/**
 * Giao diện cho thuê on-chain: thuê, trả tiền thuê, kết thúc hợp đồng,
 * hủy tin và thu tiền cọc khi tenant trễ hạn.
 */
function RentalPanel({ rental, tokenId, info, account, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [statusType, setStatusType] = useState("info");

  if (!info) return null;

  const showStatus = (message, type = "info") => {
    setStatus(message);
    setStatusType(type);
  };

  const rent = ethers.utils.formatEther(info.monthlyRentWei);
  const deposit = ethers.utils.formatEther(info.depositWei);
  const firstPayment = info.depositWei.add(info.monthlyRentWei);
  const isLandlord = sameAddress(account, info.landlord);
  const isTenant = sameAddress(account, info.tenant);
  const isListed = info.status === RENTAL_STATUS.Listed;
  const isActive = info.status === RENTAL_STATUS.Active;
  const fullyPaid = info.paidMonths >= info.leaseMonths;
  const termOver = isActive && info.leaseEnd > 0 && info.chainTime >= info.leaseEnd;

  const run = async (label, send, successMessage) => {
    try {
      setBusy(true);
      showStatus(`${label}...`);
      const transaction = await send();
      showStatus(`Đang chờ xác nhận giao dịch ${transaction.hash}...`);
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error(`Giao dịch thất bại trên blockchain (hash: ${transaction.hash}).`);
      }
      if (onChanged) {
        // Panel có thể biến mất sau giao dịch (hết cho thuê) nên để parent
        // hiển thị thông báo thành công.
        setStatus("");
        await onChanged(successMessage);
      } else {
        showStatus(successMessage, "success");
      }
    } catch (error) {
      console.error(`${label} thất bại:`, error);
      showStatus(describeError(error, `${label} thất bại.`), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleStartLease = () =>
    run(
      "Đang gửi giao dịch thuê",
      () => rental.startLease(tokenId, { value: firstPayment }),
      `Đã bắt đầu hợp đồng thuê. Đã trả ${ethers.utils.formatEther(
        firstPayment
      )} ETH (cọc ${deposit} + tháng đầu ${rent}).`
    );

  const handlePayRent = () =>
    run(
      "Đang trả tiền thuê",
      () => rental.payRent(tokenId, { value: info.monthlyRentWei }),
      `Đã trả tiền thuê kỳ ${info.paidMonths + 1}/${info.leaseMonths}.`
    );

  const handleEndLease = () =>
    run(
      "Đang kết thúc hợp đồng",
      () => rental.endLease(tokenId),
      `Hợp đồng đã kết thúc. Tiền cọc ${deposit} ETH đã được ghi nhận để người thuê rút (nút "Rút tiền"), NFT đã về lại chủ nhà.`
    );

  const handleCancelListing = () => {
    if (!window.confirm("Hủy tin cho thuê và lấy lại NFT?")) return;
    run(
      "Đang hủy tin cho thuê",
      () => rental.cancelListing(tokenId),
      "Đã hủy tin cho thuê. NFT đã về lại ví của bạn."
    );
  };

  const handleClaimDeposit = () => {
    if (
      !window.confirm(
        "Người thuê đã trễ hạn. Thu tiền cọc sẽ chấm dứt hợp đồng và lấy lại NFT. Tiếp tục?"
      )
    ) {
      return;
    }
    run(
      "Đang thu tiền cọc",
      () => rental.claimDeposit(tokenId),
      `Đã chấm dứt hợp đồng. Tiền cọc ${deposit} ETH đã được ghi nhận cho bạn (nút "Rút tiền").`
    );
  };

  return (
    <div className="rental-panel">
      <div className="escrow-summary">
        <p>
          Trạng thái:{" "}
          <strong>{isListed ? "Đang cho thuê (chờ người thuê)" : "Đang được thuê"}</strong>
        </p>
        <p>
          Giá thuê: <strong>{rent} ETH/tháng</strong>
        </p>
        <p>
          Tiền cọc: <strong>{deposit} ETH</strong>
        </p>
        <p>
          Thời hạn: <strong>{info.leaseMonths} tháng</strong> (mỗi kỳ 30 ngày)
        </p>
        {isActive && (
          <>
            <p>
              Người thuê: <code>{info.tenant}</code>
            </p>
            <p>
              Đã trả: <strong>{info.paidMonths}/{info.leaseMonths} kỳ</strong>
            </p>
            <p>
              Bắt đầu: <strong>{formatDate(info.startTime)}</strong> · Kết thúc:{" "}
              <strong>{formatDate(info.leaseEnd)}</strong>
            </p>
            {!fullyPaid && (
              <p>
                Hạn trả kỳ tiếp theo: <strong>{formatDate(info.nextPaymentDue)}</strong>
              </p>
            )}
          </>
        )}
      </div>

      {isActive && info.overdue && (
        <p className="transaction-status transaction-status--error" role="alert">
          Người thuê đã trễ hạn trả tiền quá 7 ngày.
        </p>
      )}

      {status && (
        <p
          className={`transaction-status transaction-status--${statusType}`}
          role={statusType === "error" ? "alert" : "status"}
        >
          {status}
        </p>
      )}

      <div className="home__actions">
        {isListed && !account && (
          <p className="home__hint">
            Kết nối ví MetaMask để thuê bất động sản này.
          </p>
        )}

        {isListed && account && !isLandlord && (
          <button className="home__buy" type="button" onClick={handleStartLease} disabled={busy}>
            Thuê ngay ({ethers.utils.formatEther(firstPayment)} ETH)
          </button>
        )}

        {isListed && isLandlord && (
          <button
            className="home__buy home__buy--danger"
            type="button"
            onClick={handleCancelListing}
            disabled={busy}
          >
            Hủy tin cho thuê
          </button>
        )}

        {isActive && isTenant && !fullyPaid && (
          <button className="home__buy" type="button" onClick={handlePayRent} disabled={busy}>
            Trả tiền thuê kỳ {info.paidMonths + 1} ({rent} ETH)
          </button>
        )}

        {isActive && (isTenant || isLandlord) && fullyPaid && termOver && (
          <button className="home__buy" type="button" onClick={handleEndLease} disabled={busy}>
            Kết thúc hợp đồng
          </button>
        )}

        {isActive && (isTenant || isLandlord) && fullyPaid && !termOver && (
          <p className="home__hint">
            Đã trả đủ tiền thuê. Có thể kết thúc hợp đồng sau ngày{" "}
            {formatDate(info.leaseEnd)}.
          </p>
        )}

        {isActive && isLandlord && info.overdue && (
          <button
            className="home__buy home__buy--danger"
            type="button"
            onClick={handleClaimDeposit}
            disabled={busy}
          >
            Thu tiền cọc và chấm dứt hợp đồng
          </button>
        )}
      </div>
    </div>
  );
}

export default RentalPanel;
