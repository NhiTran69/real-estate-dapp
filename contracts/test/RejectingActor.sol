// SPDX-License-Identifier: MIT
pragma solidity ^0.8.17;

// CHỈ DÙNG CHO TEST: contract từ chối nhận ETH (revert trong receive) để mô
// phỏng buyer/seller cố tình làm kẹt giao dịch khi Escrow chuyển tiền trực tiếp.

interface IEscrowForTest {
    function list(uint256 _nftID, uint256 _purchasePrice, uint256 _escrowAmount) external;
    function depositEarnest(uint256 _nftID) external payable;
    function approveSale(uint256 _nftID) external;
    function withdraw() external;
}

interface IRealEstateForTest {
    function mint(string memory _tokenURI) external returns (uint256);
    function approve(address _to, uint256 _tokenId) external;
}

contract RejectingActor {
    bool public acceptEther;

    function setAcceptEther(bool _accept) external {
        acceptEther = _accept;
    }

    function mintAndList(
        address _realEstate,
        address _escrow,
        uint256 _price,
        uint256 _escrowAmount
    ) external returns (uint256 tokenId) {
        tokenId = IRealEstateForTest(_realEstate).mint("ipfs://rejecting-actor");
        IRealEstateForTest(_realEstate).approve(_escrow, tokenId);
        IEscrowForTest(_escrow).list(tokenId, _price, _escrowAmount);
    }

    function deposit(address _escrow, uint256 _nftID) external payable {
        IEscrowForTest(_escrow).depositEarnest{value: msg.value}(_nftID);
    }

    function approveSale(address _escrow, uint256 _nftID) external {
        IEscrowForTest(_escrow).approveSale(_nftID);
    }

    function withdraw(address _escrow) external {
        IEscrowForTest(_escrow).withdraw();
    }

    // RealEstate dùng _safeMint nên contract nhận NFT phải implement hàm này.
    function onERC721Received(address, address, uint256, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC721Received.selector;
    }

    receive() external payable {
        require(acceptEther, "RejectingActor: ETH rejected");
    }
}
