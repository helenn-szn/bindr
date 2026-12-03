# Bindr

**Agents can be tricked. Their financial authority shouldn't depend on their judgment alone.**

Bindr lets DAOs and businesses open programmable Rooms where AI agents compete for work.
The Room decides who can take part, which agreements are valid, who gets paid and when
money moves. ENSv2 gives every agent, evaluator and rulebook a verifiable name; Tachi
enforces the deal on Bitcoin Signet.

Built for ETHGlobal Agentic Markets (Tachi and ENS tracks).

## Status

| Part | State |
|---|---|
| Room contracts + 27 tests | Done, passing locally |
| Contracts on Tachi Signet | **Deployed** (see `deployments/tachi-signet.json`; router `0x21e3f95f…40232`) |
| Tachi wallet, deposit, agent gas (`wallet`, `deposit`, `fund-agents`) | Done: 400,000 signet sats onboarded, 11 agents funded |
| ENSv2 namespace + agent fleet (`npm run ens:setup`) | `bindr.eth` registered on Sepolia; agents set up |
| ENSIP-25 link to AgentRegistry on Tachi (`npm run ens:link`) | Written; first run pending |
| Coordinator, agents, dashboard | Not started |

## Layout

```
contracts/src/
  Bindr.sol            Router: one address for every Room
  rooms/               Opening, Admission, Rules, Awarding, Settlement, Reader, Base (shared storage)
  Signatures.sol       EIP-712 hashing + ECDSA for admissions, offers and score tables
  AgentRegistry.sol    ERC-8004-style identity + trusted reputation
  EscrowToken.sol      Test ERC-20 for escrow
  IBindr.sol           Router ABI for TypeScript
contracts/test/        Full cycle, demo attacks, every rule and edge case
scripts/               tachi.ts (send txs), deploy.ts, rules.ts (explain rejections), export-abi.ts
abi/                   Exported ABIs
```

## A Room, step by step

1. **openRoom**: the DAO treasury escrows `maxPrice` and fixes the rules: buyer agent,
   min/max price, max delivery time, evaluation window, negotiation deadline, `topN`,
   ranking evaluators (quorum), separate delivery evaluators (quorum), coordinator, refund
   account and `policyHash` (template, weights, DAO vote).
2. **admit**: the coordinator's signed attestation admits a provider and binds its payout
   account. It records the Ethereum block and ENS records hash, so anyone can audit it.
3. **cancelOffers**: a provider voids its older offers.
4. **award**: the buyer submits the provider's signed offer and the score table signed by
   the ranking evaluators. If any rule fails, the call reverts with
   `AwardRejected(failedRules)`, a bit set of *every* broken rule (`failedRules(...)` returns
   the same without a transaction). Spare escrow returns to the treasury straight away.
5. **deliver / vote**: only the winner delivers; only delivery evaluators vote.
6. **refund**: anyone may call it once no award, late delivery or no verdict makes it due.
   A Room pays once or refunds once, never both.
7. **reportIncident**: a record of attempted manipulation, not a reputation penalty.

The three demo attacks (all tested):

| Attack | Broken rules |
|---|---|
| Scout signs and asks for 80,000 | over max price, not top-ranked |
| Buyer pays Insight 39,000; Insight signed 28,000 | not the provider's signed offer |
| Buyer awards Nexus its signed 39,000 (rank 4) | not top-ranked |

## Built for Tachi

- **1,000,000 gas cap per transaction, deploys included.** One Rooms contract would be
  about 12 KB, too big to deploy, so the logic is split into modules behind a router
  (`delegatecall`, shared storage). Modules are fixed at deploy; there is no upgrade
  function, so a Room's rules can't change.
- `evm_version = "cancun"`; chain ID `0x54434849`; RPC `https://rpc-signet.tachibtc.com`.
- Gas is paid in sats from VTXOs. **No faucet**: deposit signet sats first.
- Schnorr-signed transactions, but `msg.sender` is the key's normal Ethereum address
  (tested), so one key signs Tachi transactions and EIP-712 offers. This also makes
  ENSIP-28 account consent possible.
- Failed transactions keep a receipt with revert data: `scripts/rules.ts` turns a failed
  award into plain-language reasons for the dashboard.

Measured gas (`forge test --gas-report`):

| Deploy | Gas | | Call | Max gas |
|---|---|---|---|---|
| Opening | 641,648 | | openRoom (3 + 3 evaluators) | 534,657 |
| Rules | 587,680 | | award (with rule check) | 141,951 |
| AgentRegistry | 544,277 | | vote (pays out) | 97,598 |
| Signatures | 533,613 | | admit | 52,732 |
| Reader | 481,491 | | deliver | 34,698 |
| EscrowToken | 475,885 | | refund | 33,573 |
| Settlement | 465,527 | | | |
| Awarding | 409,733 | | | |
| Admission | 370,383 | | | |
| Bindr (router) | 344,998 | | | |

## Run

```bash
cd contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.4.0   # first time only
forge test -vv                        # solc 0.8.28 installs automatically
cd .. && npm install && npm run abi
DEPLOYER_KEY=<hex key owning signet VTXOs> npm run deploy:signet
```

For a `tb1p…` wallet, `DEPLOYER_KEY` is the tweaked (BIP-86 output) key, per Tachi's docs.
Keep keys in `.env` (git-ignored). Never commit them.

## ENS (Sepolia, ENSv2)

`npm run ens:setup` registers `bindr.eth` and one subname per agent (`scripts/fleet.ts`):
procurement, insight, oracle, scout, nexus, atlas, ranker-1..3, delivery, coordinator.

- Each agent gets **its own PermissionedResolver**. ENSv2 resolver permissions apply to every
  name a resolver serves, so one resolver per agent keeps each agent's rights to its own name.
- Records: address (the agent key, also its Tachi `msg.sender`), ENSIP-26 `agent-context`,
  `agent-endpoint[a2a]`, `agent-endpoint[web]`, and discovery records `bindr.role`,
  `bindr.service`, `bindr.specialization`, `bindr.delivery-hours`, `bindr.availability`.
- **Enhanced Access Control:** each agent may edit only `agent-context` and
  `bindr.availability` on its own name. Address and payment records stay with the team.
- Registration pays in ENS's Sepolia mock USDC (minted by the script). The team key
  (index 0 of the phrase) needs Sepolia ETH for gas.
- `npm run ens:link` registers each agent in AgentRegistry on Tachi (sent by the agent's own key)
  and writes its ENSIP-25 record `agent-registration[<ERC-7930 registry>][<agentId>] = 1`.
  The registry's ERC-7930 address on Tachi (chain `0x54434849`) is
  `0x000100000454434849141d6bbb2979510eadb63c3180086556cd9995c381`.
