import { useEffect, useState } from "react";
import { loadPropertyHistory } from "../utils/propertyHistory";

const formatTime = (timestamp) =>
  timestamp ? new Date(timestamp * 1000).toLocaleString("vi-VN") : "";

/**
 * Lịch sử sự kiện on-chain (audit trail) của một bất động sản: đọc event từ
 * RealEstate, Escrow và Rental theo tokenId. `refreshKey` đổi thì tải lại.
 */
function PropertyHistory({ realEstate, escrow, rental, tokenId, refreshKey }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const history = await loadPropertyHistory(
          { realEstate, escrow, rental },
          tokenId
        );
        if (!cancelled) setEntries(history);
      } catch (error) {
        console.error("Không thể tải lịch sử on-chain:", error);
        if (!cancelled) setEntries([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [realEstate, escrow, rental, tokenId, refreshKey]);

  return (
    <div className="property-history">
      <h3>Lịch sử on-chain</h3>
      {loading && <p>Đang tải lịch sử...</p>}
      {!loading && entries.length === 0 && <p>Chưa có sự kiện nào.</p>}
      {!loading && entries.length > 0 && (
        <ol className="property-history__list">
          {entries.map((entry) => (
            <li key={entry.key} className="property-history__item">
              <span className="property-history__event">{entry.event}</span>
              <span>{entry.description}</span>
              <small title={entry.transactionHash}>
                Block #{entry.blockNumber}
                {entry.timestamp ? ` · ${formatTime(entry.timestamp)}` : ""}
              </small>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default PropertyHistory;
