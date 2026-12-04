// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title Undercard Racks
/// @notice The 24 pieces that hang in the Basement: 8 house fighters x 3 tiers.
///         Token ids are 1 to 24 and nothing else. Each id can be minted once,
///         ever, and there is no burn, so a piece never comes back to the rack.
/// @dev Who wins a piece is decided by the game (claim_item in Postgres). This
///      contract only records it on Kaspa (Igra) once the winner links a wallet.
///      After that the token is an ordinary ERC-721: its holder can sell or give
///      it away, and the game reads ownership from the chain.
contract UndercardRacks is ERC721, Ownable2Step {
    /// The world has 24 pieces. Not a cap that can be raised: there is no setter.
    uint256 public constant MAX_ID = 24;

    /// The game server's key. It can mint, and nothing else: it holds no tokens
    /// and has no approval over anyone's.
    address public minter;

    /// Metadata base, e.g. https://undercard.example/api/racks/  (id appended).
    string private _base;
    bool public metadataFrozen;

    event MinterChanged(address indexed previous, address indexed next);
    event BaseURIChanged(string base);
    event MetadataFrozen();

    error NotMinter(address caller);
    error BadId(uint256 id);
    error ZeroAddress();
    error Frozen();

    constructor(address owner_, address minter_, string memory base_)
        ERC721("Undercard Racks", "RACK")
        Ownable(owner_)
    {
        if (minter_ == address(0)) revert ZeroAddress();
        minter = minter_;
        _base = base_;
        emit MinterChanged(address(0), minter_);
    }

    /// @notice Record a piece for the fighter who won it. Reverts if the id is
    ///         outside 1..24 or was ever minted before (OpenZeppelin's _mint
    ///         refuses an id that exists, and with no burn an id exists forever).
    function mint(address to, uint256 id) external {
        if (msg.sender != minter) revert NotMinter(msg.sender);
        if (id == 0 || id > MAX_ID) revert BadId(id);
        _mint(to, id); // reverts on to == address(0) and on an existing id
    }

    /// @notice Replace the server key, e.g. if it leaks. Owner only.
    function setMinter(address next) external onlyOwner {
        if (next == address(0)) revert ZeroAddress();
        emit MinterChanged(minter, next);
        minter = next;
    }

    function setBaseURI(string calldata base_) external onlyOwner {
        if (metadataFrozen) revert Frozen();
        _base = base_;
        emit BaseURIChanged(base_);
    }

    /// @notice One-way: after this the metadata location can never change.
    function freezeMetadata() external onlyOwner {
        metadataFrozen = true;
        emit MetadataFrozen();
    }

    function _baseURI() internal view override returns (string memory) {
        return _base;
    }
}
