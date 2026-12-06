import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";

/**
 * Hiển thị số ETH đang chờ rút trong Escrow (tiền hoàn cọc khi hủy giao dịch
 * hoặc tiền bán khi giao dịch hoàn tất) và cho phép rút về ví.
 * Escrow dùng cơ chế pull payment: tiền không tự chuyển mà người nhận phải rút.
 */
function WithdrawPanel({
  contract,
  escrow,
  account,
  refreshKey = 0,
  sourceLabel = "tiền hoàn cọc hoặc tiền bán bất động sản",
}) {
  // `escrow` giữ để tương thích; Rental và Escrow có cùng interface rút tiền.
  const target = contract || escrow;
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("info");

  const loadPending = useCallback(async () => {
    if (!target || !account) {
      setPending(null);
      return;
    }
    try {
      setPending(await target.pendingWithdrawals(account));
    } catch (error) {
      console.error("Không thể đọc số tiền chờ rút:", error);
      setPending(null);
    }
  }, [target, account]);

  useEffect(() => {
    setMessage("");
    loadPending();
  }, [loadPending, refreshKey]);

  const handleWithdraw = async () => {
    if (!pending || pending.isZero()) return;
    const amount = ethers.utils.formatEther(pending);
    try {
      setBusy(true);
      setMessageType("info");
      setMessage("Đang gửi giao dịch rút tiền...");
      const transaction = await target.withdraw();
      setMessage(`Đang chờ xác nhận giao dịch ${transaction.hash}...`);
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("Giao dịch rút tiền thất bại trên blockchain.");
      }
      const remaining = await target.pendingWithdrawals(account);
      if (!remaining.isZero()) {
        throw new Error("Blockchain chưa ghi nhận việc rút tiền.");
      }
      setPending(remaining);
      setMessageType("success");
      setMessage(`Đã rút ${amount} ETH về ví.`);
    } catch (error) {
      console.error("Lỗi rút tiền:", error);
      setMessageType("error");
      setMessage(
        error.code === 4001 || error.code === "ACTION_REJECTED"
          ? "Bạn đã từ chối giao dịch rút tiền trong MetaMask."
          : error.reason || error.message || "Rút tiền thất bại."
      );
    } finally {
      setBusy(false);
    }
  };

  const hasPending = pending && !pending.isZero();
  if (!hasPending && !message) {
    return null;
  }

  return (
    <div
      className={`wallet-banner wallet-banner--${
        messageType === "error" ? "error" : "info"
      }`}
      role={messageType === "error" ? "alert" : "status"}
    >
      <span>
        {hasPending
          ? `Bạn có ${ethers.utils.formatEther(
              pending
            )} ETH đang chờ rút (${sourceLabel}).`
          : ""}
        {message && ` ${message}`}
      </span>
      {hasPending && (
        <button type="button" onClick={handleWithdraw} disabled={busy}>
          {busy ? "Đang rút..." : "Rút tiền"}
        </button>
      )}
    </div>
  );
}

export default WithdrawPanel;
