import { useEffect, useState } from "react";
import { fetchIPFSStatus, isIPFSConfigured } from "./ipfs";

export const IPFS_STATUS_RETRY_MS = 5000;

/**
 * Theo dõi trạng thái backend IPFS (/api/ipfs/status).
 * Khi backend chưa chạy hoặc chưa cấu hình Pinata, tự kiểm tra lại sau mỗi
 * `retryMs` cho tới khi sẵn sàng, để người dùng không phải reload trang.
 */
export default function useIPFSStatus(retryMs = IPFS_STATUS_RETRY_MS) {
  const [status, setStatus] = useState(() => ({
    loading: !isIPFSConfigured(),
    configured: isIPFSConfigured(),
    unreachable: false,
    error: "",
  }));

  useEffect(() => {
    let active = true;
    let timer = null;

    const check = async () => {
      const next = await fetchIPFSStatus();
      if (!active) return;

      setStatus({
        loading: false,
        configured: Boolean(next?.configured),
        unreachable: Boolean(next?.unreachable),
        error: next?.error || "",
      });

      if (!next?.configured && retryMs > 0) {
        timer = setTimeout(check, retryMs);
      }
    };

    check();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [retryMs]);

  return status;
}
