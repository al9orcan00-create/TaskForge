// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract TaskForge {
    enum JobState {
        None,
        Open,
        Claimed,
        Submitted,
        Accepted,
        Disputed,
        Refunded,
        Slashed
    }

    struct Job {
        address creator;
        address agent;
        bytes32 specHash;
        bytes32 resultHash;
        string resultUri;
        uint256 reward;
        uint256 bond;
        uint256 minBond;
        uint64 deadline;
        JobState state;
    }

    address public immutable admin;
    address public treasury;
    uint16 public platformFeeBps;
    uint256 public nextJobId;
    bool private locked;

    mapping(uint256 => Job) private jobs;

    event JobCreated(uint256 indexed jobId, address indexed creator, bytes32 specHash, uint256 reward, uint256 minBond, uint64 deadline);
    event JobClaimed(uint256 indexed jobId, address indexed agent, uint256 bond);
    event ResultSubmitted(uint256 indexed jobId, address indexed agent, bytes32 resultHash, string resultUri);
    event ResultAccepted(uint256 indexed jobId, address indexed agent, uint256 payout, uint256 fee);
    event JobDisputed(uint256 indexed jobId, bytes32 disputeHash);
    event JobRefunded(uint256 indexed jobId, uint256 amount);
    event JobSlashed(uint256 indexed jobId, uint256 creatorPayout);

    error NotAdmin();
    error NotCreator();
    error NotAgent();
    error BadState();
    error BadDeadline();
    error BadValue();
    error TransferFailed();
    error Reentrant();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier nonReentrant() {
        if (locked) revert Reentrant();
        locked = true;
        _;
        locked = false;
    }

    constructor(address initialAdmin, address initialTreasury, uint16 initialPlatformFeeBps) {
        require(initialAdmin != address(0), "admin=0");
        require(initialPlatformFeeBps <= 1_000, "fee too high");
        admin = initialAdmin;
        treasury = initialTreasury == address(0) ? initialAdmin : initialTreasury;
        platformFeeBps = initialPlatformFeeBps;
        nextJobId = 1;
    }

    function setTreasury(address newTreasury) external onlyAdmin {
        require(newTreasury != address(0), "treasury=0");
        treasury = newTreasury;
    }

    function setPlatformFeeBps(uint16 newPlatformFeeBps) external onlyAdmin {
        require(newPlatformFeeBps <= 1_000, "fee too high");
        platformFeeBps = newPlatformFeeBps;
    }

    function createJob(bytes32 specHash, uint64 deadline, uint256 minBond) external payable returns (uint256 jobId) {
        if (msg.value == 0 || specHash == bytes32(0)) revert BadValue();
        if (deadline <= block.timestamp) revert BadDeadline();

        jobId = nextJobId++;
        jobs[jobId] = Job({
            creator: msg.sender,
            agent: address(0),
            specHash: specHash,
            resultHash: bytes32(0),
            resultUri: "",
            reward: msg.value,
            bond: 0,
            minBond: minBond,
            deadline: deadline,
            state: JobState.Open
        });

        emit JobCreated(jobId, msg.sender, specHash, msg.value, minBond, deadline);
    }

    function claimJob(uint256 jobId) external payable {
        Job storage job = jobs[jobId];
        if (job.state != JobState.Open) revert BadState();
        if (msg.value < job.minBond) revert BadValue();
        if (block.timestamp >= job.deadline) revert BadDeadline();

        job.agent = msg.sender;
        job.bond = msg.value;
        job.state = JobState.Claimed;

        emit JobClaimed(jobId, msg.sender, msg.value);
    }

    function submitResult(uint256 jobId, bytes32 resultHash, string calldata resultUri) external {
        Job storage job = jobs[jobId];
        if (job.state != JobState.Claimed) revert BadState();
        if (msg.sender != job.agent) revert NotAgent();
        if (resultHash == bytes32(0)) revert BadValue();
        if (block.timestamp > job.deadline) revert BadDeadline();

        job.resultHash = resultHash;
        job.resultUri = resultUri;
        job.state = JobState.Submitted;

        emit ResultSubmitted(jobId, msg.sender, resultHash, resultUri);
    }

    function acceptResult(uint256 jobId) external nonReentrant {
        Job storage job = jobs[jobId];
        if (job.state != JobState.Submitted) revert BadState();
        if (msg.sender != job.creator) revert NotCreator();

        job.state = JobState.Accepted;
        uint256 fee = (job.reward * platformFeeBps) / 10_000;
        uint256 payout = job.reward + job.bond - fee;

        _send(job.agent, payout);
        if (fee != 0) _send(treasury, fee);

        emit ResultAccepted(jobId, job.agent, payout, fee);
    }

    function disputeResult(uint256 jobId, bytes32 disputeHash) external {
        Job storage job = jobs[jobId];
        if (job.state != JobState.Submitted) revert BadState();
        if (msg.sender != job.creator) revert NotCreator();
        if (disputeHash == bytes32(0)) revert BadValue();

        job.state = JobState.Disputed;
        emit JobDisputed(jobId, disputeHash);
    }

    function refundExpiredJob(uint256 jobId) external nonReentrant {
        Job storage job = jobs[jobId];
        if (job.state != JobState.Open) revert BadState();
        if (msg.sender != job.creator) revert NotCreator();
        if (block.timestamp <= job.deadline) revert BadDeadline();

        job.state = JobState.Refunded;
        uint256 amount = job.reward;
        _send(job.creator, amount);

        emit JobRefunded(jobId, amount);
    }

    function slashAbandonedJob(uint256 jobId) external nonReentrant {
        Job storage job = jobs[jobId];
        if (job.state != JobState.Claimed) revert BadState();
        if (msg.sender != job.creator) revert NotCreator();
        if (block.timestamp <= job.deadline) revert BadDeadline();

        job.state = JobState.Slashed;
        uint256 creatorPayout = job.reward + job.bond;
        _send(job.creator, creatorPayout);

        emit JobSlashed(jobId, creatorPayout);
    }

    function getJob(uint256 jobId) external view returns (Job memory) {
        return jobs[jobId];
    }

    function _send(address to, uint256 amount) private {
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
