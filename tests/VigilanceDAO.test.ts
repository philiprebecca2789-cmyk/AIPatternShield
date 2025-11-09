import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV, principalCV, boolCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_STAKE_AMOUNT = 101;
const ERR_INSUFFICIENT_STAKE = 102;
const ERR_CHALLENGE_ALREADY_EXISTS = 103;
const ERR_CHALLENGE_NOT_FOUND = 104;
const ERR_VOTING_NOT_OPEN = 105;
const ERR_ALREADY_VOTED = 106;
const ERR_INSUFFICIENT_VOTES = 107;
const ERR_INVALID_SIMILARITY_SCORE = 108;
const ERR_BOUNTY_CLAIMED = 109;
const ERR_INVALID_ORACLE_SIGNAL = 110;
const ERR_MAX_CHALLENGES_EXCEEDED = 111;
const ERR_STAKE_LOCKED = 112;
const ERR_UNSTAKE_PERIOD_NOT_ENDED = 113;
const ERR_INVALID_VOTING_THRESHOLD = 105;

interface Stake {
  amount: number;
  lockedUntil: number;
  delegatedTo: string | null;
}

interface Challenge {
  targetHash: string;
  similarityScore: number;
  submitter: string;
  votesFor: number;
  votesAgainst: number;
  totalStakedVotes: number;
  bounty: number;
  status: string;
  createdAt: number;
  resolvedAt: number | null;
  oracleSignal: boolean | null;
}

interface VoteKey {
  challenger: number;
  voter: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class VigilanceDAOMock {
  state: {
    nextChallengeId: number;
    maxChallenges: number;
    votingDuration: number;
    majorityThreshold: number;
    bountyBase: number;
    oracleContract: string | null;
    admin: string;
    stakes: Map<string, Stake>;
    challenges: Map<number, Challenge>;
    votes: Map<string, boolean>; // serialized key
    claimedBounties: Map<number, boolean>;
  } = {
    nextChallengeId: 0,
    maxChallenges: 500,
    votingDuration: 144,
    majorityThreshold: 51,
    bountyBase: 10000,
    oracleContract: null,
    admin: "ST1ADMIN",
    stakes: new Map(),
    challenges: new Map(),
    votes: new Map(),
    claimedBounties: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextChallengeId: 0,
      maxChallenges: 500,
      votingDuration: 144,
      majorityThreshold: 51,
      bountyBase: 10000,
      oracleContract: null,
      admin: "ST1ADMIN",
      stakes: new Map(),
      challenges: new Map(),
      votes: new Map(),
      claimedBounties: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
  }

  setOracleContract(oracle: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.state.oracleContract !== null) return { ok: false, value: ERR_INVALID_ORACLE_SIGNAL };
    if (oracle === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.oracleContract = oracle;
    return { ok: true, value: true };
  }

  setMajorityThreshold(thresh: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (thresh <= 0 || thresh > 100) return { ok: false, value: ERR_INVALID_VOTING_THRESHOLD };
    this.state.majorityThreshold = thresh;
    return { ok: true, value: true };
  }

  stakeTokens(amount: number): Result<number> {
    if (amount <= 0) return { ok: false, value: ERR_INVALID_STAKE_AMOUNT };
    if (!this.state.oracleContract) return { ok: false, value: ERR_INVALID_ORACLE_SIGNAL };
    const current = this.getUserStake(this.caller);
    const newAmount = current + amount;
    const lockUntil = this.blockHeight + this.state.votingDuration;
    this.state.stakes.set(this.caller, {
      amount: newAmount,
      lockedUntil: lockUntil,
      delegatedTo: null,
    });
    return { ok: true, value: newAmount };
  }

  unstakeTokens(amount: number): Result<number> {
    const stake = this.state.stakes.get(this.caller);
    if (!stake || stake.amount < amount) return { ok: false, value: ERR_INSUFFICIENT_STAKE };
    if (this.blockHeight < stake.lockedUntil) return { ok: false, value: ERR_STAKE_LOCKED };
    const newAmount = stake.amount - amount;
    this.state.stakes.set(this.caller, {
      ...stake,
      amount: newAmount,
      lockedUntil: newAmount > 0 ? stake.lockedUntil : 0,
    });
    return { ok: true, value: newAmount };
  }

  submitChallenge(targetHash: string, similarity: number): Result<number> {
    if (this.state.nextChallengeId >= this.state.maxChallenges) return { ok: false, value: ERR_MAX_CHALLENGES_EXCEEDED };
    if (similarity < 50 || similarity > 100) return { ok: false, value: ERR_INVALID_SIMILARITY_SCORE };
    const id = this.state.nextChallengeId;
    if (this.state.challenges.has(id)) return { ok: false, value: ERR_CHALLENGE_ALREADY_EXISTS };
    const bounty = this.state.bountyBase + (100 * similarity);
    this.state.challenges.set(id, {
      targetHash,
      similarityScore: similarity,
      submitter: this.caller,
      votesFor: 0,
      votesAgainst: 0,
      totalStakedVotes: 0,
      bounty,
      status: "active",
      createdAt: this.blockHeight,
      resolvedAt: null,
      oracleSignal: null,
    });
    this.state.nextChallengeId++;
    return { ok: true, value: id };
  }

  voteOnChallenge(id: number, support: boolean): Result<boolean> {
    const challenge = this.state.challenges.get(id);
    if (!challenge) return { ok: false, value: ERR_CHALLENGE_NOT_FOUND };
    if (challenge.status !== "active") return { ok: false, value: ERR_VOTING_NOT_OPEN };
    const voteKey = JSON.stringify({ challenger: id, voter: this.caller });
    if (this.state.votes.has(voteKey)) return { ok: false, value: ERR_ALREADY_VOTED };
    const stake = this.getUserStake(this.caller);
    if (stake <= 0) return { ok: false, value: ERR_INSUFFICIENT_STAKE };
    this.state.votes.set(voteKey, support);
    const newVotesFor = challenge.votesFor + (support ? stake : 0);
    const newVotesAgainst = challenge.votesAgainst + (!support ? stake : 0);
    const totalStakedVotes = challenge.totalStakedVotes + stake;
    this.state.challenges.set(id, {
      ...challenge,
      votesFor: newVotesFor,
      votesAgainst: newVotesAgainst,
      totalStakedVotes,
    });
    return { ok: true, value: true };
  }

  resolveChallenge(id: number, oracleSig: boolean): Result<number> {
    if (!this.state.oracleContract) return { ok: false, value: ERR_INVALID_ORACLE_SIGNAL };
    const challenge = this.state.challenges.get(id);
    if (!challenge) return { ok: false, value: ERR_CHALLENGE_NOT_FOUND };
    if (challenge.status !== "active") return { ok: false, value: ERR_VOTING_NOT_OPEN };
    const totalVotes = challenge.totalStakedVotes;
    const forVotes = challenge.votesFor;
    const threshold = (this.state.majorityThreshold * totalVotes) / 100;
    const isMajority = forVotes >= threshold;
    const newStatus = (isMajority && oracleSig) ? "infringing" : "dismissed";
    this.state.challenges.set(id, {
      ...challenge,
      status: newStatus,
      resolvedAt: this.blockHeight,
      oracleSignal: oracleSig,
    });
    return { ok: true, value: isMajority && oracleSig ? 1 : 0 };
  }

  claimBounty(id: number): Result<number> {
    const claimed = this.state.claimedBounties.get(id);
    if (claimed) return { ok: false, value: ERR_BOUNTY_CLAIMED };
    const challenge = this.state.challenges.get(id);
    if (!challenge || challenge.status !== "infringing") return { ok: false, value: ERR_INSUFFICIENT_VOTES };
    this.state.claimedBounties.set(id, true);
    const bounty = challenge.bounty;
    const submitter = challenge.submitter;
    // Mock transfer
    return { ok: true, value: bounty };
  }

  getUserStake(who: string): number {
    const stake = this.state.stakes.get(who);
    return stake ? stake.amount : 0;
  }

  getChallenge(id: number): Challenge | null {
    return this.state.challenges.get(id) || null;
  }

  getVoteStatus(id: number, voter: string): boolean | null {
    const voteKey = JSON.stringify({ challenger: id, voter });
    return this.state.votes.get(voteKey) || null;
  }

  getChallengeCount(): Result<number> {
    return { ok: true, value: this.state.nextChallengeId };
  }
}

describe("VigilanceDAO", () => {
  let contract: VigilanceDAOMock;

  beforeEach(() => {
    contract = new VigilanceDAOMock();
    contract.reset();
    contract.blockHeight = 100;
  });

  it("sets oracle contract successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setOracleContract("ST2ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.oracleContract).toBe("ST2ORACLE");
  });

  it("rejects setting oracle contract by non-admin", () => {
    const result = contract.setOracleContract("ST2ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects setting oracle contract twice", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    const result = contract.setOracleContract("ST3ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ORACLE_SIGNAL);
  });

  it("sets majority threshold successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setMajorityThreshold(60);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.majorityThreshold).toBe(60);
  });

  it("rejects invalid majority threshold", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setMajorityThreshold(101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_VOTING_THRESHOLD);
  });

  it("stakes tokens successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    const result = contract.stakeTokens(5000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(5000);
    const stake = contract.state.stakes.get("ST1TEST");
    expect(stake?.amount).toBe(5000);
    expect(stake?.lockedUntil).toBe(244);
  });

  it("rejects staking zero or negative amount", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    const result = contract.stakeTokens(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STAKE_AMOUNT);
  });

  it("rejects staking without oracle contract", () => {
    const result = contract.stakeTokens(5000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ORACLE_SIGNAL);
  });

  it("unstakes tokens successfully after lock period", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(5000);
    contract.blockHeight = 250;
    const result = contract.unstakeTokens(2000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(3000);
  });

  it("rejects unstaking during lock period", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(5000);
    const result = contract.unstakeTokens(2000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_STAKE_LOCKED);
  });

  it("rejects unstaking more than staked", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(5000);
    contract.blockHeight = 250;
    const result = contract.unstakeTokens(6000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_STAKE);
  });

  it("submits challenge successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    const result = contract.submitChallenge("abc123def456...", 75);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const challenge = contract.getChallenge(0);
    expect(challenge?.targetHash).toBe("abc123def456...");
    expect(challenge?.similarityScore).toBe(75);
    expect(challenge?.bounty).toBe(17500);
    expect(challenge?.status).toBe("active");
  });

  it("rejects challenge with invalid similarity score", () => {
    const result = contract.submitChallenge("abc123def456...", 40);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_SIMILARITY_SCORE);
  });

  it("rejects max challenges exceeded", () => {
    contract.state.maxChallenges = 1;
    contract.submitChallenge("hash1", 75);
    const result = contract.submitChallenge("hash2", 80);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_CHALLENGES_EXCEEDED);
  });

  it("votes on challenge successfully for support", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(1000);
    contract.submitChallenge("hash1", 75);
    const result = contract.voteOnChallenge(0, true);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const challenge = contract.getChallenge(0);
    expect(challenge?.votesFor).toBe(1000);
    expect(challenge?.totalStakedVotes).toBe(1000);
  });

  it("votes on challenge successfully against", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(1000);
    contract.submitChallenge("hash1", 75);
    const result = contract.voteOnChallenge(0, false);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const challenge = contract.getChallenge(0);
    expect(challenge?.votesAgainst).toBe(1000);
  });

  it("rejects voting without stake", () => {
    contract.submitChallenge("hash1", 75);
    const result = contract.voteOnChallenge(0, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_STAKE);
  });

  it("rejects voting after already voted", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(1000);
    contract.submitChallenge("hash1", 75);
    contract.voteOnChallenge(0, true);
    const result = contract.voteOnChallenge(0, false);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_VOTED);
  });

  it("rejects voting on inactive challenge", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(1000);
    contract.submitChallenge("hash1", 75);
    contract.state.challenges.get(0)!.status = "dismissed";
    const result = contract.voteOnChallenge(0, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_VOTING_NOT_OPEN);
  });

  it("resolves challenge to infringing with majority and oracle sig", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(1000);
    contract.caller = "ST2VOTER";
    contract.stakeTokens(1000); // Simulate multi-staker via caller change
    contract.caller = "ST1TEST";
    const submitResult = contract.submitChallenge("hash1", 75);
    const id = submitResult.value as number;
    contract.voteOnChallenge(id, true);
    contract.caller = "ST2VOTER";
    contract.voteOnChallenge(id, true);
    contract.caller = "ST1TEST";
    const result = contract.resolveChallenge(id, true);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    const challenge = contract.getChallenge(id);
    expect(challenge?.status).toBe("infringing");
    expect(challenge?.resolvedAt).toBe(100);
  });

  it("resolves challenge to dismissed without majority", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    contract.stakeTokens(1000);
    contract.caller = "ST2VOTER";
    contract.stakeTokens(1000);
    contract.caller = "ST1TEST";
    const submitResult = contract.submitChallenge("hash1", 75);
    const id = submitResult.value as number;
    contract.voteOnChallenge(id, false);
    contract.caller = "ST2VOTER";
    contract.voteOnChallenge(id, true);
    contract.caller = "ST1TEST";
    const result = contract.resolveChallenge(id, true);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const challenge = contract.getChallenge(id);
    expect(challenge?.status).toBe("dismissed");
  });

  it("claims bounty successfully for infringing challenge", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    const submitResult = contract.submitChallenge("hash1", 75);
    const id = submitResult.value as number;
    contract.state.challenges.get(id)!.status = "infringing";
    const result = contract.claimBounty(id);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(17500);
    expect(contract.state.claimedBounties.get(id)).toBe(true);
  });

  it("rejects claiming bounty for non-infringing", () => {
    const submitResult = contract.submitChallenge("hash1", 75);
    const id = submitResult.value as number;
    const result = contract.claimBounty(id);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_VOTES);
  });

  it("rejects claiming already claimed bounty", () => {
    const submitResult = contract.submitChallenge("hash1", 75);
    const id = submitResult.value as number;
    contract.state.challenges.get(id)!.status = "infringing";
    contract.claimBounty(id);
    const result = contract.claimBounty(id);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_BOUNTY_CLAIMED);
  });

  it("returns correct challenge count", () => {
    contract.submitChallenge("hash1", 75);
    contract.submitChallenge("hash2", 80);
    const result = contract.getChallengeCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("parses Clarity types for challenge submission", () => {
    const hashCV = stringAsciiCV("abc123def456ghi789jkl012mno345pqr678stu901");
    const scoreCV = uintCV(75);
    expect(hashCV.value).toBe("abc123def456ghi789jkl012mno345pqr678stu901");
    expect(Number(scoreCV.value)).toBe(75);
  });

  it("rejects resolve without oracle contract", () => {
    const submitResult = contract.submitChallenge("hash1", 75);
    const id = submitResult.value as number;
    const result = contract.resolveChallenge(id, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ORACLE_SIGNAL);
  });

  it("rejects resolve for non-existent challenge", () => {
    contract.caller = "ST1ADMIN";
    contract.setOracleContract("ST2ORACLE");
    contract.caller = "ST1TEST";
    const result = contract.resolveChallenge(999, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CHALLENGE_NOT_FOUND);
  });
});