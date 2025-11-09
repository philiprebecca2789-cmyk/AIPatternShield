(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-STAKE-AMOUNT u101)
(define-constant ERR-INSUFFICIENT-STAKE u102)
(define-constant ERR-CHALLENGE-ALREADY-EXISTS u103)
(define-constant ERR-CHALLENGE-NOT-FOUND u104)
(define-constant ERR-VOTING-NOT-OPEN u105)
(define-constant ERR-ALREADY-VOTED u106)
(define-constant ERR-INSUFFICIENT-VOTES u107)
(define-constant ERR-INVALID-SIMILARITY-SCORE u108)
(define-constant ERR-BOUNTY-CLAIMED u109)
(define-constant ERR-INVALID-ORACLE-SIGNAL u110)
(define-constant ERR-MAX-CHALLENGES-EXCEEDED u111)
(define-constant ERR-STAKE-LOCKED u112)
(define-constant ERR-UNSTAKE-PERIOD-NOT-ENDED u113)
(define-data-var next-challenge-id uint u0)
(define-data-var max-challenges uint u500)
(define-data-var voting-duration uint u144) ;; ~1 day in blocks
(define-data-var majority-threshold uint u51) ;; 51%
(define-data-var bounty-base uint u10000)
(define-data-var oracle-contract (optional principal) none)
(define-data-var admin principal tx-sender)
(define-map stakes
  principal
  {
    amount: uint,
    locked-until: uint,
    delegated-to: (optional principal)
  }
)
(define-map challenges
  uint
  {
    target-hash: (string-ascii 64),
    similarity-score: uint,
    submitter: principal,
    votes-for: uint,
    votes-against: uint,
    total-staked-votes: uint,
    bounty: uint,
    status: (string-ascii 10),
    created-at: uint,
    resolved-at: (optional uint),
    oracle-signal: (optional bool)
  }
)
(define-map votes
  { challenger: uint, voter: principal }
  bool
)
(define-map claimed-bounties
  uint
  bool
)
(define-read-only (get-stake (who principal))
  (map-get? stakes who)
)
(define-read-only (get-challenge (id uint))
  (map-get? challenges id)
)
(define-read-only (get-vote-status (id uint) (voter principal))
  (map-get? votes { challenger: id, voter: voter })
)
(define-read-only (is-challenge-active (id uint))
  (match (map-get? challenges id)
    c (is-eq (get status c) "active")
    false
  )
)
(define-private (validate-stake-amount (amt uint))
  (if (> amt u0) (ok true) (err ERR-INVALID-STAKE-AMOUNT))
)
(define-private (validate-similarity-score (score uint))
  (if (and (<= score u100) (>= score u50)) (ok true) (err ERR-INVALID-SIMILARITY-SCORE))
)
(define-private (validate-oracle-signal (sig (optional bool)))
  (if (is-some sig) (ok true) (err ERR-INVALID-ORACLE-SIGNAL))
)
(define-private (get-user-stake (who principal))
  (match (get-stake who)
    s (get amount s)
    u0
  )
)
(define-private (can-vote (who principal) (id uint))
  (let (
        (stake (get-user-stake who))
        (voted (is-some (get-vote-status id who)))
        (active (is-challenge-active id))
      )
    (and (> stake u0) (not voted) active)
  )
)
(define-public (set-oracle-contract (oracle principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-none (var-get oracle-contract)) (err ERR-INVALID-ORACLE-SIGNAL))
    (var-set oracle-contract (some oracle))
    (ok true)
  )
)
(define-public (set-majority-threshold (thresh uint))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (and (> thresh u0) (<= thresh u100)) (err ERR-INVALID-VOTING-THRESHOLD))
    (var-set majority-threshold thresh)
    (ok true)
  )
)
(define-public (stake-tokens (amount uint))
  (let (
        (caller tx-sender)
      )
    (try! (validate-stake-amount amount))
    (asserts! (is-some (var-get oracle-contract)) (err ERR-INVALID-ORACLE-SIGNAL))
    (let (
          (current (get-user-stake caller))
          (new-amount (+ current amount))
          (lock-until (+ block-height (var-get voting-duration)))
        )
      (map-set stakes caller
        {
          amount: new-amount,
          locked-until: lock-until,
          delegated-to: none
        }
      )
      (print { event: "tokens-staked", staker: caller, amount: new-amount })
      (ok new-amount)
    )
  )
)
(define-public (unstake-tokens (amount uint))
  (let (
        (caller tx-sender)
        (stake-opt (get-stake caller))
      )
    (match stake-opt
      s
        (begin
          (asserts! (>= (get amount s) amount) (err ERR-INSUFFICIENT-STAKE))
          (asserts! (<= block-height (get locked-until s)) (err ERR-STAKE-LOCKED))
          (let (
                (new-amount (- (get amount s) amount))
              )
            (map-set stakes caller
              {
                amount: new-amount,
                locked-until: (if (> new-amount u0) (get locked-until s) u0),
                delegated-to: (get delegated-to s)
              }
            )
            (print { event: "tokens-unstaked", staker: caller, amount: new-amount })
            (ok new-amount)
          )
        )
      (err ERR-INSUFFICIENT-STAKE)
    )
  )
)
(define-public (submit-challenge (target-hash (string-ascii 64)) (similarity uint))
  (let (
        (next-id (var-get next-challenge-id))
        (current-max (var-get max-challenges))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-CHALLENGES-EXCEEDED))
    (try! (validate-similarity-score similarity))
    (asserts! (is-none (map-get? challenges next-id)) (err ERR-CHALLENGE-ALREADY-EXISTS))
    (let (
          (bounty (+ (var-get bounty-base) (* u100 similarity)))
        )
      (map-set challenges next-id
        {
          target-hash: target-hash,
          similarity-score: similarity,
          submitter: tx-sender,
          votes-for: u0,
          votes-against: u0,
          total-staked-votes: u0,
          bounty: bounty,
          status: "active",
          created-at: block-height,
          resolved-at: none,
          oracle-signal: none
        }
      )
      (var-set next-challenge-id (+ next-id u1))
      (print { event: "challenge-submitted", id: next-id, hash: target-hash })
      (ok next-id)
    )
  )
)
(define-public (vote-on-challenge (id uint) (support bool))
  (let (
        (caller tx-sender)
        (stake-opt (get-stake caller))
        (challenge-opt (get-challenge id))
      )
    (match challenge-opt
      c
        (begin
          (asserts! (is-eq (get status c) "active") (err ERR-VOTING-NOT-OPEN))
          (asserts! (not (default-to false (get-vote-status id caller))) (err ERR-ALREADY-VOTED))
          (let (
                (stake (get-user-stake caller))
                (votes-for (if support (get votes-for c) (get votes-for c)))
                (votes-against (if (not support) (get votes-against c) (get votes-against c)))
                (total-votes (+ (get total-staked-votes c) stake))
              )
            (map-set votes { challenger: id, voter: caller } support)
            (map-set challenges id
              {
                target-hash: (get target-hash c),
                similarity-score: (get similarity-score c),
                submitter: (get submitter c),
                votes-for: (+ (get votes-for c) (if support stake u0)),
                votes-against: (+ (get votes-against c) (if (not support) stake u0)),
                total-staked-votes: total-votes,
                bounty: (get bounty c),
                status: (get status c),
                created-at: (get created-at c),
                resolved-at: (get resolved-at c),
                oracle-signal: (get oracle-signal c)
              }
            )
            (print { event: "vote-cast", challenge: id, voter: caller, support: support, stake: stake })
            (ok true)
          )
        )
      (err ERR-CHALLENGE-NOT-FOUND)
    )
  )
)
(define-public (resolve-challenge (id uint) (oracle-sig bool))
  (let (
        (challenge-opt (get-challenge id))
        (oracle (var-get oracle-contract))
      )
    (asserts! (is-some oracle) (err ERR-INVALID-ORACLE-SIGNAL))
    (try! (validate-oracle-signal (some oracle-sig)))
    (match challenge-opt
      c
        (begin
          (asserts! (is-eq (get status c) "active") (err ERR-VOTING-NOT-OPEN))
          (let (
                (total-votes (get total-staked-votes c))
                (for-votes (get votes-for c))
                (threshold (* (var-get majority-threshold) total-votes u100))
                (is-majority (>= for-votes threshold))
                (new-status (if (and is-majority oracle-sig) "infringing" "dismissed"))
                (resolved-at (some block-height))
              )
            (map-set challenges id
              {
                target-hash: (get target-hash c),
                similarity-score: (get similarity-score c),
                submitter: (get submitter c),
                votes-for: (get votes-for c),
                votes-against: (get votes-against c),
                total-staked-votes: total-votes,
                bounty: (get bounty c),
                status: new-status,
                created-at: (get created-at c),
                resolved-at: resolved-at,
                oracle-signal: (some oracle-sig)
              }
            )
            (if (is-eq new-status "infringing")
                (begin
                  (print { event: "challenge-resolved-infringing", id: id })
                  (ok u1)
                )
                (begin
                  (print { event: "challenge-resolved-dismissed", id: id })
                  (ok u0)
                )
            )
          )
        )
      (err ERR-CHALLENGE-NOT-FOUND)
    )
  )
)
(define-public (claim-bounty (id uint))
  (let (
        (challenge-opt (get-challenge id))
        (claimed (map-get? claimed-bounties id))
      )
    (asserts! (is-none claimed) (err ERR-BOUNTY-CLAIMED))
    (match challenge-opt
      c
        (if (is-eq (get status c) "infringing")
            (begin
              (map-set claimed-bounties id true)
              (let (
                    (bounty (get bounty c))
                    (submitter (get submitter c))
                  )
                (as-max-len? (unwrap-panic (contract-call? .sip010-token transfer bounty tx-sender submitter none)) u0)
                (print { event: "bounty-claimed", id: id, claimant: submitter, amount: bounty })
                (ok bounty)
              )
            )
            (err ERR-INSUFFICIENT-VOTES)
        )
      (err ERR-CHALLENGE-NOT-FOUND)
    )
  )
)
(define-read-only (get-challenge-count)
  (ok (var-get next-challenge-id))
)
(define-read-only (get-staked-total)
  (fold
    get-user-stake
    (list ) ;; placeholder for principals
    u0
  )
)