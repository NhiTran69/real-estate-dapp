import { useEffect, useMemo, useState } from "react";
import { getIPFSUrlCandidates } from "../utils/ipfs";

/**
 * Hiển thị ảnh từ IPFS với cơ chế tự động chuyển gateway dự phòng khi gateway chính lỗi/chậm.
 */
function IPFSImage({ src, alt, className = "", fallback = null }) {
  const candidates = useMemo(() => getIPFSUrlCandidates(src), [src]);
  const [index, setIndex] = useState(0);
  const [failedAll, setFailedAll] = useState(false);

  useEffect(() => {
    setIndex(0);
    setFailedAll(false);
  }, [src]);

  if (!candidates.length || failedAll) {
    return fallback;
  }

  const handleError = () => {
    if (index + 1 < candidates.length) {
      setIndex((current) => current + 1);
    } else {
      setFailedAll(true);
    }
  };

  return (
    <img
      src={candidates[index]}
      alt={alt}
      className={className}
      onError={handleError}
    />
  );
}

export default IPFSImage;
