// SPDX-License-Identifier: MIT
pragma solidity ^0.8.17;

interface IERC721Rental {
    function transferFrom(address _from, address _to, uint256 _tokenId) external;

    function ownerOf(uint256 _tokenId) external view returns (address);
}

interface IRealEstateDocumentsRental {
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

/**
 * @title Rental
 * @dev Cho thuê bất động sản (NFT RealEstate) on-chain.
 *
 * Luồng:
 * 1. Chủ nhà (landlord) gọi listForRent: NFT được chuyển vào contract (giữ
 *    trong suốt thời gian rao thuê và cho thuê để không thể bán giữa chừng).
 * 2. Người thuê (tenant) gọi startLease, trả tiền cọc + tiền thuê tháng đầu.
 * 3. Tenant gọi payRent mỗi kỳ (PERIOD = 30 ngày) cho tới khi đủ leaseMonths.
 * 4. Kết thúc:
 *    - endLease: hết hạn và đã trả đủ -> hoàn toàn bộ tiền cọc cho tenant,
 *      trả NFT về landlord.
 *    - claimDeposit: tenant trễ hạn quá GRACE_PERIOD -> landlord nhận tiền
 *      cọc, chấm dứt hợp đồng, NFT về landlord.
 *    - cancelListing: landlord hủy khi chưa có tenant.
 *
 * Mọi khoản tiền dùng pull payment (pendingWithdrawals + withdraw) để một bên
 * từ chối nhận ETH không thể chặn luồng của bên kia.
 */
contract Rental {
    enum Status {
        None,
        Listed,
        Active
    }

    struct RentalInfo {
        address landlord;
        address tenant;
        uint256 monthlyRent;
        uint256 securityDeposit;
        uint256 leaseMonths;
        uint256 paidMonths;
        uint256 startTime;
        Status status;
    }

    uint256 public constant PERIOD = 30 days;
    uint256 public constant GRACE_PERIOD = 7 days;
    uint256 public constant MAX_LEASE_MONTHS = 120;

    address public nftAddress;

    mapping(uint256 => RentalInfo) public rentals;
    mapping(address => uint256) public pendingWithdrawals;

    event RentalListed(
        uint256 indexed tokenId,
        address indexed landlord,
        uint256 monthlyRent,
        uint256 securityDeposit,
        uint256 leaseMonths
    );
    event RentalCancelled(uint256 indexed tokenId, address indexed landlord);
    event LeaseStarted(
        uint256 indexed tokenId,
        address indexed tenant,
        uint256 startTime
    );
    event RentPaid(
        uint256 indexed tokenId,
        address indexed tenant,
        uint256 amount,
        uint256 paidMonths
    );
    event LeaseEnded(
        uint256 indexed tokenId,
        address indexed tenant,
        uint256 depositRefunded
    );
    event DepositClaimed(
        uint256 indexed tokenId,
        address indexed landlord,
        uint256 amount
    );
    event Withdrawal(address indexed account, uint256 amount);

    constructor(address _nftAddress) {
        nftAddress = _nftAddress;
    }

    function listForRent(
        uint256 _tokenId,
        uint256 _monthlyRent,
        uint256 _securityDeposit,
        uint256 _leaseMonths
    ) public {
        require(rentals[_tokenId].status == Status.None, "Already listed for rent");
        require(
            IERC721Rental(nftAddress).ownerOf(_tokenId) == msg.sender,
            "Only NFT owner can list"
        );
        require(_monthlyRent > 0, "Monthly rent must be greater than zero");
        require(
            _leaseMonths > 0 && _leaseMonths <= MAX_LEASE_MONTHS,
            "Invalid lease term"
        );

        rentals[_tokenId] = RentalInfo({
            landlord: msg.sender,
            tenant: address(0),
            monthlyRent: _monthlyRent,
            securityDeposit: _securityDeposit,
            leaseMonths: _leaseMonths,
            paidMonths: 0,
            startTime: 0,
            status: Status.Listed
        });

        IERC721Rental(nftAddress).transferFrom(msg.sender, address(this), _tokenId);

        emit RentalListed(
            _tokenId,
            msg.sender,
            _monthlyRent,
            _securityDeposit,
            _leaseMonths
        );
    }

    function cancelListing(uint256 _tokenId) public {
        RentalInfo storage info = rentals[_tokenId];
        require(info.status == Status.Listed, "Not available for cancel");
        require(msg.sender == info.landlord, "Only landlord can cancel");

        address landlord = info.landlord;
        delete rentals[_tokenId];

        IERC721Rental(nftAddress).transferFrom(address(this), landlord, _tokenId);
        emit RentalCancelled(_tokenId, landlord);
    }

    /**
     * @dev Tenant bắt đầu hợp đồng: trả đúng tiền cọc + tiền thuê tháng đầu.
     */
    function startLease(uint256 _tokenId) public payable {
        RentalInfo storage info = rentals[_tokenId];
        require(info.status == Status.Listed, "Not available for rent");
        require(msg.sender != info.landlord, "Landlord cannot rent own property");
        require(
            msg.value == info.securityDeposit + info.monthlyRent,
            "Must pay deposit plus first month rent"
        );

        info.tenant = msg.sender;
        info.startTime = block.timestamp;
        info.paidMonths = 1;
        info.status = Status.Active;

        pendingWithdrawals[info.landlord] += info.monthlyRent;

        emit LeaseStarted(_tokenId, msg.sender, block.timestamp);
        emit RentPaid(_tokenId, msg.sender, info.monthlyRent, 1);
    }

    /**
     * @dev Tenant trả tiền thuê cho kỳ tiếp theo (có thể trả trước).
     */
    function payRent(uint256 _tokenId) public payable {
        RentalInfo storage info = rentals[_tokenId];
        require(info.status == Status.Active, "Lease not active");
        require(msg.sender == info.tenant, "Only tenant can pay rent");
        require(info.paidMonths < info.leaseMonths, "Lease already fully paid");
        require(msg.value == info.monthlyRent, "Incorrect rent amount");

        info.paidMonths += 1;
        pendingWithdrawals[info.landlord] += msg.value;

        emit RentPaid(_tokenId, msg.sender, msg.value, info.paidMonths);
    }

    /**
     * @dev Kết thúc hợp đồng đúng hạn: đã hết thời hạn thuê và đã trả đủ.
     * Hoàn toàn bộ tiền cọc cho tenant, NFT về landlord.
     */
    function endLease(uint256 _tokenId) public {
        RentalInfo storage info = rentals[_tokenId];
        require(info.status == Status.Active, "Lease not active");
        require(
            msg.sender == info.tenant || msg.sender == info.landlord,
            "Not authorized"
        );
        require(info.paidMonths == info.leaseMonths, "Rent not fully paid");
        require(block.timestamp >= leaseEnd(_tokenId), "Lease term not over");

        address landlord = info.landlord;
        address tenant = info.tenant;
        uint256 deposit = info.securityDeposit;
        delete rentals[_tokenId];

        if (deposit > 0) {
            pendingWithdrawals[tenant] += deposit;
        }

        IERC721Rental(nftAddress).transferFrom(address(this), landlord, _tokenId);
        emit LeaseEnded(_tokenId, tenant, deposit);
    }

    /**
     * @dev Tenant trễ hạn trả tiền quá GRACE_PERIOD: landlord nhận tiền cọc,
     * chấm dứt hợp đồng và lấy lại NFT.
     */
    function claimDeposit(uint256 _tokenId) public {
        RentalInfo storage info = rentals[_tokenId];
        require(info.status == Status.Active, "Lease not active");
        require(msg.sender == info.landlord, "Only landlord can claim");
        require(isOverdue(_tokenId), "Tenant is not overdue");

        address landlord = info.landlord;
        address tenant = info.tenant;
        uint256 deposit = info.securityDeposit;
        delete rentals[_tokenId];

        if (deposit > 0) {
            pendingWithdrawals[landlord] += deposit;
        }

        IERC721Rental(nftAddress).transferFrom(address(this), landlord, _tokenId);
        emit DepositClaimed(_tokenId, landlord, deposit);
        emit LeaseEnded(_tokenId, tenant, 0);
    }

    /**
     * @dev Landlord ghi tài liệu cho NFT đang được Rental giữ.
     */
    function addPropertyDocument(
        uint256 _tokenId,
        string memory _cid,
        string memory _metadataCid,
        string memory _name,
        string memory _description,
        string memory _fileType,
        uint256 _fileSize
    ) public {
        RentalInfo storage info = rentals[_tokenId];
        require(info.status != Status.None, "Not listed for rent");
        require(msg.sender == info.landlord, "Only landlord can add document");

        IRealEstateDocumentsRental(nftAddress).addDocumentFor(
            _tokenId,
            _cid,
            _metadataCid,
            _name,
            _description,
            _fileType,
            _fileSize,
            msg.sender
        );
    }

    function withdraw() public {
        uint256 amount = pendingWithdrawals[msg.sender];
        require(amount > 0, "Nothing to withdraw");

        pendingWithdrawals[msg.sender] = 0;

        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "Withdraw failed");
        emit Withdrawal(msg.sender, amount);
    }

    /// @dev Thời điểm kết thúc hợp đồng (0 nếu chưa bắt đầu).
    function leaseEnd(uint256 _tokenId) public view returns (uint256) {
        RentalInfo storage info = rentals[_tokenId];
        if (info.status != Status.Active) return 0;
        return info.startTime + info.leaseMonths * PERIOD;
    }

    /// @dev Hạn trả kỳ tiếp theo (0 nếu không còn kỳ nào phải trả).
    function nextPaymentDue(uint256 _tokenId) public view returns (uint256) {
        RentalInfo storage info = rentals[_tokenId];
        if (info.status != Status.Active || info.paidMonths >= info.leaseMonths) {
            return 0;
        }
        return info.startTime + info.paidMonths * PERIOD;
    }

    /// @dev Tenant đã trễ hạn trả quá GRACE_PERIOD hay chưa.
    function isOverdue(uint256 _tokenId) public view returns (bool) {
        uint256 due = nextPaymentDue(_tokenId);
        return due != 0 && block.timestamp > due + GRACE_PERIOD;
    }

    function getBalance() public view returns (uint256) {
        return address(this).balance;
    }
}
