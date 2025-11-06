# AIPatternShield# AIPatternShield

A Web3 project on the Stacks blockchain using Clarity smart contracts to protect intellectual property (IP) in luxury design sketches from AI replication. Designers and luxury brands can register timestamped hashes of their sketches as NFTs, enabling provable ownership, automated licensing, and community-driven infringement detection. This solves real-world problems like rampant AI-generated knockoffs eroding brand value (e.g., fashion houses losing billions annually to IP theft), lack of verifiable provenance in digital design, and inefficient licensing processes in global supply chains.

## Project Overview

### Problem Solved
- **IP Theft via AI**: AI tools like generative models can replicate luxury patterns (e.g., Gucci motifs or Louis Vuitton monograms) in seconds, leading to counterfeits that flood markets. Traditional IP laws are slow and jurisdiction-limited.
- **Provenance & Ownership**: Designers struggle to prove originality without centralized, tamperable registries.
- **Monetization Barriers**: Secure, trackable licensing for sketches is cumbersome, hindering collaborations with manufacturers or AR/VR integrations.
- **Enforcement Gaps**: No automated way to flag replicas or enforce royalties on secondary uses.

### Solution
AIPatternShield tokenizes sketches as non-fungible tokens (NFTs) with on-chain hashes for immutable proof-of-creation. Key features:
- **Registration & Minting**: Upload sketch hashes to establish timestamped ownership.
- **AI-Resistant Watermarking**: Metadata embeds verifiable markers (e.g., via off-chain tools) that smart contracts validate.
- **Licensing Marketplace**: Permissioned access for licensees, with automated royalties.
- **Community Vigilance**: Stakers vote on potential infringements, triggering bounties or burns.
- **Real-World Impact**: Brands like Hermès could register scarf patterns, detect AI fakes via hash mismatches, and license securely to global partners, reducing losses estimated at $500B/year in counterfeits (per OECD reports).

Built on Stacks for Bitcoin-anchored security, ensuring tamper-proof records. Uses SIP-009 for NFTs and integrates with Hiro's Gaia for storage.

## Tech Stack
- **Blockchain**: Stacks (Clarity smart contracts).
- **Frontend**: React + Stacks.js (for wallet integration).
- **Storage**: Gaia (decentralized) for sketch metadata/hashes.
- **Off-Chain**: IPFS for sketch files; optional oracle (e.g., Chainlink on Stacks) for AI detection signals.
- **Testing**: Clarinet for local devnet.

## Smart Contracts (6 Core Contracts)
The system deploys 6 interconnected Clarity contracts, forming a modular DAO-like governance for IP protection. Each is "solid" with access controls (e.g., onlyOwners, multisig), events for transparency, and error handling.

1. **SketchRegistry.clar**  
   - **Purpose**: Core registry for submitting and timestamping sketch hashes. Solves provenance by storing SHA-256 hashes with creator addresses and block heights.  
   - **Key Functions**: `register-sketch` (hash, metadata → uint), `get-sketch-owner` (hash → principal).  
   - **Maps/Variables**: `{ sketches: {hash: {owner: principal, timestamp: uint, verified: bool}} }`.  
   - **Interacts With**: Triggers minting in NFT contract.

2. **LuxNFT.clar** (SIP-009 Compliant)  
   - **Purpose**: Mints NFTs representing registered sketches. Enables tradable ownership with embedded IP rights.  
   - **Key Functions**: `mint-nft` (hash → uint tokenId), `transfer` with royalty enforcement.  
   - **Maps/Variables**: Standard SIP-009 (tokens, owners, etc.); links to registry hashes.  
   - **Interacts With**: Registry for validation; RoyaltyManager for payouts.

3. **LicensingHub.clar**  
   - **Purpose**: Manages revocable licenses for sketches (e.g., time-bound access for manufacturers). Solves monetization by automating permissions and tracking usage.  
   - **Key Functions**: `issue-license` (tokenId, licensee, duration → licenseId), `revoke-license`, `check-access` (licenseId → bool).  
   - **Maps/Variables**: `{ licenses: {id: {token: uint, licensee: principal, expiry: uint, fee: uint}} }`.  
   - **Interacts With**: NFT for ownership checks; Marketplace for sales.

4. **RoyaltyManager.clar**  
   - **Purpose**: Distributes royalties from licenses/sales (e.g., 5-10% on downstream products). Addresses enforcement by escrowing funds on-chain.  
   - **Key Functions**: `claim-royalty` (tokenId → uint payout), `set-royalty-rate` (owner-only).  
   - **Maps/Variables**: `{ royalties: {token: {rate: uint, escrow: uint}} }`.  
   - **Interacts With**: All contracts for fee collection.

5. **VigilanceDAO.clar**  
   - **Purpose**: Community staking/voting for infringement detection (e.g., flag AI replicas via hash similarity scores from oracles). Solves enforcement with bounties for valid claims.  
   - **Key Functions**: `stake-sip010` (for voting power), `submit-challenge` (suspectHash → challengeId), `vote-on-challenge` (weighted by stake).  
   - **Maps/Variables**: `{ stakes: {principal: uint}, challenges: {id: {targetHash: (string-ascii 64), votesFor: uint, bounty: uint}} }`.  
   - **Interacts With**: Registry for hash verification; burns infringing NFTs on majority vote.

6. **Marketplace.clar**  
   - **Purpose**: Peer-to-peer trading of NFTs/licenses with built-in IP checks. Facilitates secondary markets while preventing unauthorized replication.  
   - **Key Functions**: `list-item` (tokenId, price → listingId), `buy-item` (escrow STX), `fulfill-sale`.  
   - **Maps/Variables**: `{ listings: {id: {seller: principal, itemType: 'nft|license', price: uint}} }`.  
   - **Interacts With**: NFT/LicensingHub for transfers; RoyaltyManager for splits.

### Contract Interactions Flow
1. Designer registers sketch hash → Registry timestamps.
2. Auto-mints NFT → LuxNFT.
3. Brand lists license → LicensingHub + Marketplace.
4. Licensee pays → RoyaltyManager escrows.
5. Community spots AI fake → VigilanceDAO votes → Potential burn/claim.

## Setup & Deployment

### Prerequisites
- Install Clarinet: `cargo install clarinet`.
- Stacks wallet (Hiro Wallet).
- Node.js for frontend.

### Local Development
1. Clone repo: `git clone <this repo> && cd AIPatternShield`.
2. Start devnet: `clarinet integrate`.
3. Deploy contracts: `clarinet deploy --manifest Clarcinet.toml`.
4. Test: Run `clarinet test` (includes unit tests for hash collisions, voting quorums).

### Deployment to Mainnet
- Use Hiro's deploy tools: Update `Clarcinet.toml` with mainnet URLs.
- Fund deployer with STX.
- Verify on Hiro Explorer.

### Frontend Quickstart
```bash
cd frontend/
npm install
npm start  # Runs on localhost:3000, connects to Stacks via @stacks/connect
```
- UI: Upload sketch → Hash via JS → Call `register-sketch`.

## Security & Audits
- **Access Controls**: All functions guarded by `is-owner?` or `is-signer?`.
- **Reentrancy**: No external calls during state writes.
- **Gas Optimization**: Limits on map sizes (e.g., max 1000 sketches/user).
- **Audit Plan**: Recommend external audit (e.g., via KDE) before mainnet.
- **Upgrades**: Proxy pattern for future iterations.

## Contributing
- Fork, PR with tests.
- Issues: Tag as `enhancement` for AI oracle integration.

## License
MIT. Sketches remain IP of creators.