// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

// Interface tối thiểu của ERC721 để Escrow có thể chuyển NFT.
interface IERC721 {
    function transferFrom(address _from, address _to, uint256 _tokenId) external;

    function ownerOf(uint256 _tokenId) external view returns (address);
}

interface IRealEstateDocuments {
    function addDocumentFor(
        uint256 _tokenId,
        string memory _cid,
        string memory _metadataCid,
        string memory _name,
        string memory _description,
        string memory _fileType,
        uint256 _fileSize,
        address _uploadedBy
    ) external;
}

contract Escrow {
    address public nftAddress;       // Địa chỉ contract RealEstate (ERC721)
    address public inspector;        // Người kiểm định bất động sản

    // Thời hạn ký quỹ tính từ lần đặt cọc đầu tiên. Quá hạn mà giao dịch chưa
    // hoàn tất thì buyer hoặc seller được hủy để tránh kẹt tiền cọc / NFT.
    uint256 public constant DEFAULT_ESCROW_DURATION = 7 days;

    // Lý do hủy (cancellationReason / SaleCancelled.reason)
    uint8 public constant CANCEL_BY_SELLER = 1;
    uint8 public constant CANCEL_BY_BUYER = 2;
    uint8 public constant CANCEL_BY_INSPECTOR = 3;
    uint8 public constant CANCEL_EXPIRED = 4;


    mapping(uint256 => bool) public isListed;          // NFT đã được niêm yết chưa
    mapping(uint256 => uint256) public purchasePrice;  // Giá bán
    mapping(uint256 => uint256) public escrowAmount;   // Tiền đặt cọc tối thiểu
    mapping(uint256 => address) public buyer;          // Người mua của NFT này
    mapping(uint256 => address payable) public sellerOf;

    mapping(uint256 => bool) public inspectionPassed;              // inspectionPassed[nftID] = true nếu inspection đã đạt
    mapping(uint256 => mapping(address => bool)) public approval;  // approval[nftID][address] = true nếu address đã approve giao dịch
    mapping(uint256 => uint256) public buyerDeposit;               // ETH buyer đã cọc cho từng NFT

    mapping(uint256 => bool) public paymentCompleted;
    mapping(uint256 => bool) public saleCompleted;
    mapping(uint256 => address) public completedBuyer;
    mapping(uint256 => address) public completedSeller;
    mapping(uint256 => uint8) public cancellationReason;
    mapping(uint256 => uint256) public escrowDeadline; // 0 nếu chưa có buyer

    // Pull payment: tiền hoàn/tiền bán được ghi nhận vào đây và người nhận tự
    // gọi withdraw(). Nhờ vậy một địa chỉ từ chối nhận ETH (contract revert
    // trong receive) không thể chặn cancelSale/finalizeSale và làm kẹt NFT.
    mapping(address => uint256) public pendingWithdrawals;

    // Ghi nhận tiền hoàn cho buyer (có thể rút qua withdraw()).
    event BuyerRefunded(
        uint256 indexed tokenId,
        address indexed buyer,
        uint256 amount
    );
    // Ghi nhận tiền bán cho seller (có thể rút qua withdraw()).
    event SellerPaid(
        uint256 indexed tokenId,
        address indexed seller,
        uint256 amount
    );
    event DepositMade(
        uint256 indexed tokenId,
        address indexed buyer,
        uint256 amount,
        uint256 totalDeposit
    );
    event SaleApproved(uint256 indexed tokenId, address indexed seller);
    event SaleCancelled(
        uint256 indexed tokenId,
        address indexed triggeredBy,
        uint8 reason
    );
    event Withdrawal(address indexed account, uint256 amount);

    modifier onlyBuyer(uint256 _nftID) {
        require(msg.sender == buyer[_nftID], "Only buyer can call this method");
        _;
    }

    modifier onlyInspector() {
        require(msg.sender == inspector, "Only inspector can call this method");
        _;
    }

    constructor(address _nftAddress, address _inspector) {
        nftAddress = _nftAddress;
        inspector = _inspector;
    }

    function list(uint256 _nftID, uint256 _purchasePrice, uint256 _escrowAmount) public {
        require(!isListed[_nftID], "NFT is already listed");
        require(
            IERC721(nftAddress).ownerOf(_nftID) == msg.sender,
            "Only NFT owner can list"
        );
        require(_purchasePrice > 0, "Purchase price must be greater than zero");
        require(_escrowAmount > 0, "Escrow amount must be greater than zero");
        require(_escrowAmount <= _purchasePrice, "Escrow amount cannot exceed purchase price");

        // Chuyển NFT từ seller sang hợp đồng Escrow
        IERC721(nftAddress).transferFrom(msg.sender, address(this), _nftID);

        isListed[_nftID] = true;
        saleCompleted[_nftID] = false;
        paymentCompleted[_nftID] = false;
        cancellationReason[_nftID] = 0;
        completedBuyer[_nftID] = address(0);
        completedSeller[_nftID] = address(0);
        buyerDeposit[_nftID] = 0;
        inspectionPassed[_nftID] = false;
        sellerOf[_nftID] = payable(msg.sender);
        purchasePrice[_nftID] = _purchasePrice;
        escrowAmount[_nftID] = _escrowAmount;
    }

    /**
     * @dev Buyer nạp tiền cọc. Có thể nạp nhiều lần cho tới khi đủ giá bán.
     * Buyer đầu tiên sẽ trở thành buyer chính thức của giao dịch.
     * Việc nạp thêm không phụ thuộc vào approve của seller, tránh deadlock:
     * seller chỉ approve khi tổng cọc đã đạt escrowAmount.
     */
    function depositEarnest(uint256 _nftID) public payable {
        require(isListed[_nftID], "NFT not listed");
        require(!paymentCompleted[_nftID], "Payment already completed");
        require(msg.value > 0, "Deposit must be greater than zero");

        address currentBuyer = buyer[_nftID];
        if (currentBuyer == address(0)) {
            // Tránh xung đột lợi ích: seller không tự mua, inspector (người
            // kiểm định và finalize) không được làm buyer.
            require(msg.sender != sellerOf[_nftID], "Seller cannot be buyer");
            require(msg.sender != inspector, "Inspector cannot be buyer");
            buyer[_nftID] = msg.sender;
            escrowDeadline[_nftID] = block.timestamp + DEFAULT_ESCROW_DURATION;
        } else {
            require(msg.sender == currentBuyer, "Only buyer can call this method");
        }

        uint256 newDeposit = buyerDeposit[_nftID] + msg.value;
        require(
            newDeposit <= purchasePrice[_nftID],
            "Deposit exceeds purchase price"
        );

        buyerDeposit[_nftID] = newDeposit;
        if (newDeposit == purchasePrice[_nftID]) {
            paymentCompleted[_nftID] = true;
        }

        emit DepositMade(_nftID, buyer[_nftID], msg.value, newDeposit);
    }

    function getBalance() public view returns (uint256) {
        return address(this).balance;
    }

    /**
     * @dev Seller ghi tài liệu cho NFT đang được Escrow giữ.
     * RealEstate.addDocument yêu cầu msg.sender là owner; vì vậy Escrow forward
     * và dùng addDocumentFor để giữ đúng uploadedBy là seller.
     */
    function addPropertyDocument(
        uint256 _nftID,
        string memory _cid,
        string memory _metadataCid,
        string memory _name,
        string memory _description,
        string memory _fileType,
        uint256 _fileSize
    ) public {
        require(isListed[_nftID], "NFT not listed");
        require(msg.sender == sellerOf[_nftID], "Only seller can add document");

        IRealEstateDocuments(nftAddress).addDocumentFor(
            _nftID,
            _cid,
            _metadataCid,
            _name,
            _description,
            _fileType,
            _fileSize,
            msg.sender
        );
    }

    
    function updateInspectionStatus(uint256 _nftID, bool _passed)
        public
        onlyInspector
    {
        require(isListed[_nftID], "NFT not listed");
        require(buyer[_nftID] != address(0), "No buyer yet");
        inspectionPassed[_nftID] = _passed;
    }

    // Phê duyệt giao dịch từ các bên liên quan
    function approveSale(uint256 _nftID) public {
        require(isListed[_nftID], "NFT not listed");
        require(buyer[_nftID] != address(0), "No buyer yet");
        require(msg.sender == sellerOf[_nftID], "Only seller can approve");
        require(
            buyerDeposit[_nftID] >= escrowAmount[_nftID],
            "Buyer deposit not confirmed"
        );
        approval[_nftID][msg.sender] = true;
        emit SaleApproved(_nftID, msg.sender);
    }

    function finalizeSale(uint256 _nftID) public {
        require(isListed[_nftID], "NFT not listed");
        require(buyer[_nftID] != address(0), "No buyer yet");
        require(msg.sender == inspector, "Only inspector can finalize");
        require(inspectionPassed[_nftID], "Inspection not passed");
        require(approval[_nftID][sellerOf[_nftID]], "Seller not approved");

        uint256 price = purchasePrice[_nftID];
        uint256 total = buyerDeposit[_nftID];
        require(total >= price, "Insufficient funds");

        address _buyer = buyer[_nftID];
        address payable _seller = sellerOf[_nftID];

        saleCompleted[_nftID] = true;
        completedBuyer[_nftID] = _buyer;
        completedSeller[_nftID] = _seller;

        // Cập nhật trạng thái TRƯỚC khi chuyển tiền / NFT
        _resetSale(_nftID);

        // Ghi nhận đúng giá bán cho seller (seller tự rút qua withdraw())
        pendingWithdrawals[_seller] += price;
        emit SellerPaid(_nftID, _seller, price);

        // Tiền dư (nếu có) ghi nhận hoàn lại buyer
        uint256 excess = total - price;
        if (excess > 0) {
            pendingWithdrawals[_buyer] += excess;
            emit BuyerRefunded(_nftID, _buyer, excess);
        }

        // Chuyển NFT cho buyer
        IERC721(nftAddress).transferFrom(address(this), _buyer, _nftID);
    }

    // Hủy giao dịch khi inspection chưa đạt: hoàn tiền, trả NFT về seller
    function cancelSale(uint256 _nftID) public {
        require(isListed[_nftID], "NFT not listed");
        require(
            msg.sender == buyer[_nftID] ||
                msg.sender == sellerOf[_nftID] ||
                msg.sender == inspector,
            "Not authorized"
        );
        require(!inspectionPassed[_nftID], "Inspection already passed");
        require(!approval[_nftID][sellerOf[_nftID]], "Sale already approved");

        uint8 reason;
        if (msg.sender == sellerOf[_nftID]) {
            reason = CANCEL_BY_SELLER;
        } else if (msg.sender == buyer[_nftID]) {
            reason = CANCEL_BY_BUYER;
        } else {
            reason = CANCEL_BY_INSPECTOR;
        }
        _cancel(_nftID, reason);
    }

    /**
     * @dev Hủy giao dịch quá hạn ký quỹ (học từ Propy Smart Escrow): nếu sau
     * escrowDeadline giao dịch vẫn chưa finalize (ví dụ inspector/seller trì
     * hoãn sau bước kiểm định), buyer hoặc seller được hủy bất kể trạng thái
     * inspection/approve. Buyer được hoàn toàn bộ cọc, NFT về seller.
     */
    function cancelExpiredSale(uint256 _nftID) public {
        require(isListed[_nftID], "NFT not listed");
        require(escrowDeadline[_nftID] != 0, "No buyer yet");
        require(
            msg.sender == buyer[_nftID] || msg.sender == sellerOf[_nftID],
            "Not authorized"
        );
        require(
            block.timestamp > escrowDeadline[_nftID],
            "Escrow not expired"
        );
        _cancel(_nftID, CANCEL_EXPIRED);
    }

    function _cancel(uint256 _nftID, uint8 _reason) private {
        address _buyer = buyer[_nftID];
        uint256 buyerRefund = buyerDeposit[_nftID];
        address payable _seller = sellerOf[_nftID];

        cancellationReason[_nftID] = _reason;
        _resetSale(_nftID);
        emit SaleCancelled(_nftID, msg.sender, _reason);

        // Trả NFT về seller
        IERC721(nftAddress).transferFrom(
            address(this),
            _seller,
            _nftID
        );

        // Ghi nhận tiền hoàn cho buyer (buyer tự rút qua withdraw())
        if (buyerRefund > 0) {
            pendingWithdrawals[_buyer] += buyerRefund;
            emit BuyerRefunded(_nftID, _buyer, buyerRefund);
        }
    }

    /**
     * @dev Rút toàn bộ tiền đang chờ (tiền hoàn cọc hoặc tiền bán).
     * Cập nhật số dư về 0 trước khi chuyển để chống reentrancy.
     */
    function withdraw() public {
        uint256 amount = pendingWithdrawals[msg.sender];
        require(amount > 0, "Nothing to withdraw");

        pendingWithdrawals[msg.sender] = 0;

        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "Withdraw failed");
        emit Withdrawal(msg.sender, amount);
    }

    // Xóa toàn bộ dữ liệu của một giao dịch
    function _resetSale(uint256 _nftID) private {
        delete isListed[_nftID];
        delete purchasePrice[_nftID];
        delete escrowAmount[_nftID];
        delete buyer[_nftID];
        delete inspectionPassed[_nftID];
        delete buyerDeposit[_nftID];
        delete paymentCompleted[_nftID];
        delete approval[_nftID][sellerOf[_nftID]];
        delete sellerOf[_nftID];
        delete escrowDeadline[_nftID];
    }
}