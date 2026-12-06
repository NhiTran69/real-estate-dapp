import { ethers } from "ethers";
import escrowAbi from "../abis/Escrow.json";
import realEstateAbi from "../abis/RealEstate.json";
import rentalAbi from "../abis/Rental.json";
import config from "../config.json";

export const DEFAULT_READONLY_RPC_URL = "http://127.0.0.1:8545";

/**
 * Tạo contract chỉ đọc (không cần ví) để khách xem danh sách bất động sản
 * và trạng thái escrow trước khi kết nối MetaMask.
 *
 * - URL RPC lấy từ REACT_APP_READONLY_RPC_URL (mặc định Hardhat local).
 * - Đặt REACT_APP_READONLY_RPC_URL=none để tắt.
 * - Trả về null nếu RPC không kết nối được hoặc chainId chưa có trong config.json.
 */
export async function getReadOnlyContracts(
  rpcUrl = process.env.REACT_APP_READONLY_RPC_URL || DEFAULT_READONLY_RPC_URL
) {
  if (!rpcUrl || rpcUrl.toLowerCase() === "none") {
    return null;
  }

  try {
    const provider = new ethers.providers.StaticJsonRpcProvider(rpcUrl);
    const network = await provider.getNetwork();
    const networkConfig = config[String(network.chainId)];
    if (!networkConfig) {
      return null;
    }

    return {
      realEstate: new ethers.Contract(
        networkConfig.realEstate.address,
        realEstateAbi,
        provider
      ),
      escrow: new ethers.Contract(
        networkConfig.escrow.address,
        escrowAbi,
        provider
      ),
      rental: networkConfig.rental
        ? new ethers.Contract(networkConfig.rental.address, rentalAbi, provider)
        : null,
    };
  } catch (error) {
    console.warn("Không thể kết nối RPC chỉ đọc:", error.message);
    return null;
  }
}
