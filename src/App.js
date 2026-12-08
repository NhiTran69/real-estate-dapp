import { useCallback, useEffect, useMemo, useState } from "react";
import { ethers } from "ethers";
import Navigation from "./components/Navigation";
import Search from "./components/Search";
import Home from "./components/Home";
import RentPage from "./components/RentPage";
import SellPage from "./components/SellPage";
import WithdrawPanel from "./components/WithdrawPanel";
import "./styles.css";
import escrowAbi from "./abis/Escrow.json";
import realEstateAbi from "./abis/RealEstate.json";
import rentalAbi from "./abis/Rental.json";
import config from "./config.json";
import { fetchJSONFromIPFS, resolveIPFSUrl } from "./utils/ipfs";
import { getReadOnlyContracts } from "./utils/readOnlyContracts";
import { readListingStatus } from "./utils/listingStatus";
import { applyPropertyFilters, DEFAULT_FILTERS } from "./utils/propertyFilters";

// Số token tải song song mỗi đợt (tránh bắn quá nhiều request IPFS/RPC một lúc).
const FETCH_BATCH_SIZE = 6;

const SUPPORTED_NETWORKS = Object.keys(config).join(", ");

function getWalletErrorMessage(error) {
  if (!error) return "Không thể kết nối ví.";
  if (error.code === 4001) {
    return "Bạn đã từ chối yêu cầu kết nối trong MetaMask. Hãy thử lại và bấm Approve/Connect.";
  }
  if (error.code === -32002) {
    return "MetaMask đang có một yêu cầu kết nối chưa hoàn tất. Hãy mở MetaMask để xử lý rồi thử lại.";
  }
  if (error.code === "UNSUPPORTED_NETWORK") {
    return error.message;
  }
  return (
    error.reason ||
    error.data?.message ||
    error.message ||
    "Không thể kết nối ví."
  );
}

function App() {
  const [searchTerm, setSearchTerm] = useState("");
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [selectedProperty, setSelectedProperty] = useState(null);
  const [account, setAccount] = useState("");
  const [escrow, setEscrow] = useState(null);
  const [realEstate, setRealEstate] = useState(null);
  const [rental, setRental] = useState(null);
  const [properties, setProperties] = useState([]);
  const [currentView, setCurrentView] = useState("properties"); // 'properties' | 'rent' | 'sell'
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState("");
  // Tăng sau mỗi giao dịch để WithdrawPanel đọc lại số tiền chờ rút.
  const [withdrawRefreshKey, setWithdrawRefreshKey] = useState(0);
  // Dữ liệu chỉ đọc (qua RPC) để xem danh sách khi chưa kết nối ví.
  const [readOnly, setReadOnly] = useState({
    realEstate: null,
    escrow: null,
    rental: null,
    properties: [],
  });

  const activeProperties = account ? properties : readOnly.properties;

  const filteredProperties = useMemo(
    () => applyPropertyFilters(activeProperties, searchTerm, filters),
    [activeProperties, searchTerm, filters]
  );

  const loadProperty = useCallback(async ({ realEstate: contract, escrow, rental }, id) => {
    const statusPromise = readListingStatus({ escrow, rental }, id);
    try {
      const tokenUri = await contract.tokenURI(id);
      const metadata = await fetchJSONFromIPFS(tokenUri);

      return {
        id,
        ...metadata,
        image: metadata.image ? resolveIPFSUrl(metadata.image) : "",
        listingStatus: await statusPromise,
      };
    } catch (error) {
      console.error(`Không thể tải metadata của property #${id}:`, error);
      // Vẫn hiển thị token để người dùng biết NFT tồn tại, nhưng đánh dấu lỗi
      // thay vì làm hỏng toàn bộ danh sách.
      return {
        id,
        name: `Property #${id}`,
        price: "",
        city: "",
        address: "",
        description: "Không thể tải metadata từ IPFS cho bất động sản này.",
        image: "",
        metadataError: true,
        listingStatus: await statusPromise,
      };
    }
  }, []);

  /**
   * Tải metadata IPFS + trạng thái on-chain theo từng đợt song song
   * (thay vì tuần tự từng token).
   */
  const fetchProperties = useCallback(
    async (contracts) => {
      if (!contracts?.realEstate) {
        return [];
      }

      const supply = (await contracts.realEstate.totalSupply()).toNumber();
      const ids = Array.from({ length: supply }, (_, index) => index + 1);
      const loadedProperties = [];

      for (let start = 0; start < ids.length; start += FETCH_BATCH_SIZE) {
        const batch = ids.slice(start, start + FETCH_BATCH_SIZE);
        loadedProperties.push(
          ...(await Promise.all(batch.map((id) => loadProperty(contracts, id))))
        );
      }

      return loadedProperties;
    },
    [loadProperty]
  );

  const loadProperties = useCallback(
    async (contracts) => {
      setProperties(await fetchProperties(contracts));
    },
    [fetchProperties]
  );

  const loadReadOnly = useCallback(async () => {
    const contracts = await getReadOnlyContracts();
    if (!contracts) return;
    try {
      const readOnlyProperties = await fetchProperties(contracts);
      setReadOnly({ ...contracts, properties: readOnlyProperties });
    } catch (error) {
      console.warn("Không thể tải danh sách chỉ đọc:", error.message);
    }
  }, [fetchProperties]);

  useEffect(() => {
    loadReadOnly();
  }, [loadReadOnly]);

  const clearWalletState = useCallback(() => {
    setAccount("");
    setEscrow(null);
    setRealEstate(null);
    setRental(null);
    setProperties([]);
    setSelectedProperty(null);
  }, []);

  const activateWallet = useCallback(
    async (providedAccounts = null, { requestAccounts = false } = {}) => {
      setWalletError("");
      setConnecting(true);

      try {
        if (!window.ethereum) {
          throw new Error(
            "MetaMask chưa được cài đặt. Vui lòng cài MetaMask tại https://metamask.io/download/."
          );
        }

        let accounts = providedAccounts;
        if (requestAccounts) {
          accounts = await window.ethereum.request({
            method: "eth_requestAccounts",
          });
        } else if (!accounts) {
          accounts = await window.ethereum.request({ method: "eth_accounts" });
        }

        if (!accounts || accounts.length === 0) {
          clearWalletState();
          if (requestAccounts) {
            setWalletError(
              "Không tìm thấy tài khoản nào. Hãy mở MetaMask, tạo hoặc chọn tài khoản rồi thử kết nối lại."
            );
          }
          return;
        }

        const nextAccount = accounts[0];
        const web3Provider = new ethers.providers.Web3Provider(window.ethereum);
        const network = await web3Provider.getNetwork();
        const networkConfig = config[String(network.chainId)];

        if (!networkConfig) {
          const networkError = new Error(
            `Mạng hiện tại (chainId ${network.chainId}) chưa được hỗ trợ. Hãy chuyển MetaMask sang Hardhat Local (chainId 31337). Các chainId đã cấu hình: ${SUPPORTED_NETWORKS}.`
          );
          networkError.code = "UNSUPPORTED_NETWORK";
          throw networkError;
        }

        const web3Signer = web3Provider.getSigner(nextAccount);
        const escrowContract = new ethers.Contract(
          networkConfig.escrow.address,
          escrowAbi,
          web3Signer
        );
        const realEstateContract = new ethers.Contract(
          networkConfig.realEstate.address,
          realEstateAbi,
          web3Signer
        );
        // Rental là tùy chọn: chỉ có khi config.json đã có địa chỉ.
        const rentalContract = networkConfig.rental
          ? new ethers.Contract(networkConfig.rental.address, rentalAbi, web3Signer)
          : null;

        await loadProperties({
          realEstate: realEstateContract,
          escrow: escrowContract,
          rental: rentalContract,
        });

        setAccount(nextAccount);
        setEscrow(escrowContract);
        setRealEstate(realEstateContract);
        setRental(rentalContract);
        setSelectedProperty(null);
        setWalletError("");
      } catch (error) {
        console.error("Error loading blockchain data:", error);
        clearWalletState();
        setWalletError(getWalletErrorMessage(error));
      } finally {
        setConnecting(false);
      }
    },
    [clearWalletState, loadProperties]
  );

  // Đăng ký listener một lần, cleanup đúng handler để tránh trùng lặp.
  useEffect(() => {
    if (!window.ethereum) {
      return undefined;
    }

    let cancelled = false;

    const handleAccountsChanged = (accounts) => {
      if (cancelled) return;
      activateWallet(accounts, { requestAccounts: false });
    };

    const handleChainChanged = () => {
      // Đổi network: tải lại để chắc chắn dùng đúng provider/contract.
      window.location.reload();
    };

    const handleDisconnect = () => {
      if (cancelled) return;
      clearWalletState();
      setWalletError("Ví đã ngắt kết nối. Bấm Connect để kết nối lại.");
    };

    window.ethereum.on("accountsChanged", handleAccountsChanged);
    window.ethereum.on("chainChanged", handleChainChanged);
    window.ethereum.on("disconnect", handleDisconnect);

    // Tự động khôi phục kết nối nếu MetaMask đã cấp quyền trước đó (không bật popup).
    window.ethereum
      .request({ method: "eth_accounts" })
      .then((accounts) => {
        if (!cancelled && accounts && accounts.length > 0) {
          activateWallet(accounts, { requestAccounts: false });
        }
      })
      .catch((error) => {
        console.warn("Không thể kiểm tra tài khoản MetaMask:", error.message);
      });

    return () => {
      cancelled = true;
      window.ethereum.removeListener("accountsChanged", handleAccountsChanged);
      window.ethereum.removeListener("chainChanged", handleChainChanged);
      window.ethereum.removeListener("disconnect", handleDisconnect);
    };
  }, [activateWallet, clearWalletState]);

  const handleConnect = () => {
    activateWallet(null, { requestAccounts: true });
  };

  const handleViewChange = (view) => {
    setCurrentView(view);
    setSelectedProperty(null);
  };

  const refreshProperties = useCallback(async () => {
    setWithdrawRefreshKey((key) => key + 1);
    if (realEstate) {
      await loadProperties({ realEstate, escrow, rental });
    } else if (readOnly.realEstate) {
      await loadReadOnly();
    }
  }, [realEstate, escrow, rental, readOnly.realEstate, loadProperties, loadReadOnly]);

  return (
    <div className="app">
      <Navigation
        account={account}
        onConnect={handleConnect}
        onViewChange={handleViewChange}
        connecting={connecting}
        currentView={currentView}
      />

      {connecting && (
        <div className="wallet-banner wallet-banner--info">
          Đang kết nối ví và tải dữ liệu blockchain...
        </div>
      )}

      {walletError && !connecting && (
        <div className="wallet-banner wallet-banner--error" role="alert">
          <span>{walletError}</span>
          <button type="button" onClick={handleConnect}>
            Thử kết nối lại
          </button>
        </div>
      )}

      {account && (
        <WithdrawPanel
          contract={escrow}
          account={account}
          refreshKey={withdrawRefreshKey}
        />
      )}
      {account && rental && (
        <WithdrawPanel
          contract={rental}
          account={account}
          refreshKey={withdrawRefreshKey}
          sourceLabel="tiền thuê nhận được hoặc tiền cọc thuê được hoàn"
        />
      )}

      <main>
        <section className="hero">
          <div className="hero-content">
            <p className="eyebrow">Real estate, reimagined</p>
            <h1>Find a place you will be proud to own.</h1>
            <p className="hero-description">
              Explore unique properties represented as NFTs and discover a
              simpler way to invest in real estate.
            </p>
            <Search
              value={searchTerm}
              onChange={setSearchTerm}
              filters={filters}
              onFiltersChange={setFilters}
            />
          </div>
        </section>

        {currentView === "rent" ? (
          <RentPage
            realEstate={realEstate}
            rental={rental}
            account={account}
            onBack={() => setCurrentView("properties")}
            onPropertyListed={refreshProperties}
          />
        ) : currentView === "sell" ? (
          <SellPage
            realEstate={realEstate}
            escrow={escrow}
            account={account}
            onBack={() => setCurrentView("properties")}
            onPropertyListed={refreshProperties}
          />
        ) : (
          <Home
            properties={filteredProperties}
            selectedProperty={selectedProperty}
            onSelectProperty={setSelectedProperty}
            onClose={() => setSelectedProperty(null)}
            escrow={escrow || readOnly.escrow}
            realEstate={realEstate || readOnly.realEstate}
            rental={account ? rental : readOnly.rental}
            account={account}
            onRefreshProperties={refreshProperties}
          />
        )}
      </main>
      <footer className="footer">Real Estate DApp</footer>
    </div>
  );
}

export default App;
