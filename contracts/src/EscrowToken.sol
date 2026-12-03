// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test token for Room escrow on Tachi Signet (contracts can't hold native BTC yet).
///         Open minting: test value only.
contract EscrowToken is ERC20 {
    constructor() ERC20("Bindr Escrow Test", "BXT") {}

    function decimals() public pure override returns (uint8) {
        return 0;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
