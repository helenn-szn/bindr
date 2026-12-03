// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AgentRegistry
/// @notice ERC-8004-style identity and reputation for Bindr agents. An agent's ENS name
///         points here through its ENSIP-25 record.
/// @dev Ratings are kept per rater. A Room reads reputation only from the evaluators it
///      trusts, so ratings an agent arranges for itself count for nothing there.
contract AgentRegistry {
    struct Agent {
        address owner;
        address account;
        string name; // ENS name, e.g. insight.bindr.eth
    }

    struct Score {
        uint64 n;
        uint64 total;
    }

    uint256 public count;
    mapping(uint256 => Agent) public agent;
    mapping(uint256 => mapping(address => Score)) public scoreBy;

    event AgentRegistered(uint256 indexed id, address indexed owner, address account, string name);
    event AgentAccountChanged(uint256 indexed id, address account);
    event Rated(uint256 indexed id, address indexed rater, uint8 score, bytes32 indexed roomRef, bytes32 evidence);

    error NotAgentOwner();
    error NoSuchAgent();
    error ScoreOutOfRange();
    error CannotRateSelf();

    function register(string calldata name, address account) external returns (uint256 id) {
        id = ++count;
        agent[id] = Agent(msg.sender, account, name);
        emit AgentRegistered(id, msg.sender, account, name);
    }

    function setAccount(uint256 id, address account) external {
        if (agent[id].owner != msg.sender) revert NotAgentOwner();
        agent[id].account = account;
        emit AgentAccountChanged(id, account);
    }

    function rate(uint256 id, uint8 score, bytes32 roomRef, bytes32 evidence) external {
        Agent storage a = agent[id];
        if (a.owner == address(0)) revert NoSuchAgent();
        if (score > 100) revert ScoreOutOfRange();
        if (msg.sender == a.owner || msg.sender == a.account) revert CannotRateSelf();
        Score storage s = scoreBy[id][msg.sender];
        s.n += 1;
        s.total += score;
        emit Rated(id, msg.sender, score, roomRef, evidence);
    }

    /// @return n trusted ratings (sample size) @return avg average 0-100, 0 if unrated
    function trustedScore(uint256 id, address[] calldata trusted) external view returns (uint64 n, uint64 avg) {
        uint64 total;
        for (uint256 i; i < trusted.length; ++i) {
            Score memory s = scoreBy[id][trusted[i]];
            n += s.n;
            total += s.total;
        }
        if (n != 0) avg = total / n;
    }
}
