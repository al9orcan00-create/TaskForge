import { BrowserProvider, Contract, formatEther, getAddress, JsonRpcProvider, keccak256, parseEther, toUtf8Bytes, ZeroAddress } from "ethers";
import { BriefcaseBusiness, createIcons } from "lucide";
import "./styles.css";

type EthereumProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: "accountsChanged" | "chainChanged", handler: (...args: unknown[]) => void): void;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }

  interface ImportMetaEnv {
    readonly VITE_RITUAL_RPC_URL?: string;
    readonly VITE_RITUAL_CHAIN_ID?: string;
    readonly VITE_TASKFORGE_ADDRESS?: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

type JobRecord = {
  id: number;
  creator: string;
  agent: string;
  specHash: string;
  resultHash: string;
  resultUri: string;
  reward: bigint;
  bond: bigint;
  minBond: bigint;
  deadline: number;
  state: number;
};

const taskForgeAbi = [
  "function nextJobId() view returns (uint256)",
  "function getJob(uint256 jobId) view returns (tuple(address creator,address agent,bytes32 specHash,bytes32 resultHash,string resultUri,uint256 reward,uint256 bond,uint256 minBond,uint64 deadline,uint8 state))",
  "function createJob(bytes32 specHash,uint64 deadline,uint256 minBond) payable returns (uint256 jobId)",
  "function claimJob(uint256 jobId) payable",
  "function submitResult(uint256 jobId,bytes32 resultHash,string resultUri)",
  "function acceptResult(uint256 jobId)",
  "function disputeResult(uint256 jobId,bytes32 disputeHash)",
  "function refundExpiredJob(uint256 jobId)",
  "function slashAbandonedJob(uint256 jobId)"
];

const stateLabels = ["None", "Open", "Claimed", "Submitted", "Accepted", "Disputed", "Refunded", "Slashed"];
const deployedTaskForgeAddress = "0xb497a902288b76Eb0cdca8B8C2aD4E70C2e4d02b";
const contractAddress = import.meta.env.VITE_TASKFORGE_ADDRESS || deployedTaskForgeAddress;
const rpcUrl = import.meta.env.VITE_RITUAL_RPC_URL || "https://rpc.ritualfoundation.org";
const chainId = Number(import.meta.env.VITE_RITUAL_CHAIN_ID || 1979);
const chainHex = `0x${chainId.toString(16)}`;

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Missing app root");

app.innerHTML = `
  <header class="shell">
    <nav class="nav">
      <a class="mark" href="#top" aria-label="Ritual TaskForge home">
        <span class="mark-icon" aria-hidden="true"><i data-lucide="briefcase-business"></i></span>
        <span>
          <strong>Ritual</strong>
          <small>TaskForge</small>
        </span>
      </a>
      <div class="nav-links">
        <a href="#jobs">Jobs</a>
        <a href="#escrow">Escrow</a>
        <a href="#receipts">Receipts</a>
        <a href="#docs">Docs</a>
      </div>
      <button class="wallet-button" data-connect type="button">Connect Wallet</button>
    </nav>

    <section class="hero" id="top">
      <img class="hero-art" src="/assets/taskforge-hero.png" alt="" />
      <div class="hero-copy">
        <p class="eyebrow">Ritual execution market</p>
        <h1>Work orders with teeth.</h1>
        <p>
          Post agent jobs with locked rewards, require a bond before work begins,
          and settle every result through public execution receipts.
        </p>
        <div class="hero-actions">
          <a href="#jobs">Open onchain board</a>
          <button data-refresh type="button">Refresh chain</button>
        </div>
      </div>
      <aside class="forge-meter">
        <span>TaskForge contract</span>
        <strong data-job-count>0</strong>
        <div class="meter"><i data-meter></i></div>
        <p data-status>Reading Ritual testnet...</p>
      </aside>
    </section>
  </header>

  <main>
    <section class="job-section" id="jobs">
      <div class="section-title">
        <p>Live board</p>
        <h2>Claimable work, bonded execution.</h2>
      </div>
      <div class="jobs-layout">
        <div class="job-list" data-job-list></div>
        <article class="inspector" data-inspector></article>
      </div>
    </section>

    <section class="escrow-section" id="escrow">
      <div>
        <p class="eyebrow">Escrow writer</p>
        <h2>Create and operate real jobs.</h2>
        <p class="muted">
          These forms write to the deployed TaskForge contract when a contract address is configured.
        </p>
      </div>
      <div class="action-stack">
        <form class="calculator" data-create-form>
          <h3>Create job</h3>
          <label>
            Job spec text
            <input name="specText" autocomplete="off" required />
          </label>
          <div class="form-grid">
            <label>
              Reward
              <input name="reward" type="number" min="0.0001" step="0.0001" required />
            </label>
            <label>
              Min bond
              <input name="minBond" type="number" min="0" step="0.0001" required />
            </label>
          </div>
          <label>
            Deadline minutes from now
            <input name="deadlineMinutes" type="number" min="1" step="1" required />
          </label>
          <button type="submit">Create job onchain</button>
        </form>

        <form class="calculator compact" data-operate-form>
          <h3>Operate job</h3>
          <div class="form-grid">
            <label>
              Job ID
              <input name="jobId" inputmode="numeric" required />
            </label>
            <label>
              Bond / score
              <input name="amount" type="number" min="0" step="0.0001" />
            </label>
          </div>
          <label>
            Result URI or dispute note
            <input name="note" autocomplete="off" />
          </label>
          <div class="button-grid">
            <button name="action" value="claim" type="submit">Claim</button>
            <button name="action" value="submit" type="submit">Submit result</button>
            <button name="action" value="accept" type="submit">Accept</button>
            <button name="action" value="dispute" type="submit">Dispute</button>
            <button name="action" value="refund" type="submit">Refund expired</button>
            <button name="action" value="slash" type="submit">Slash abandoned</button>
          </div>
        </form>
      </div>
    </section>

    <section class="receipt-section" id="receipts">
      <div class="rail-title">
        <p>Receipt rail</p>
        <h2>Every visible row comes from contract storage.</h2>
      </div>
      <div class="receipt-rail" data-receipts></div>
    </section>

    <section class="docs" id="docs">
      <a href="https://ritual.net/" target="_blank" rel="noreferrer">Ritual</a>
      <a href="https://docs.ritualfoundation.org/" target="_blank" rel="noreferrer">Docs</a>
      <a href="https://explorer.ritualfoundation.org/" target="_blank" rel="noreferrer">Explorer</a>
      <a href="https://whitepaper.ritualfoundation.org/" target="_blank" rel="noreferrer">Whitepaper</a>
    </section>
  </main>
`;

createIcons({ icons: { BriefcaseBusiness } });

const readProvider = new JsonRpcProvider(rpcUrl, chainId);
const readContract = contractAddress ? new Contract(contractAddress, taskForgeAbi, readProvider) : null;
const connectButton = document.querySelector<HTMLButtonElement>("[data-connect]");
const refreshButton = document.querySelector<HTMLButtonElement>("[data-refresh]");
const statusNode = document.querySelector<HTMLElement>("[data-status]");
const jobCountNode = document.querySelector<HTMLElement>("[data-job-count]");
const meterNode = document.querySelector<HTMLElement>("[data-meter]");
const jobList = document.querySelector<HTMLDivElement>("[data-job-list]");
const inspector = document.querySelector<HTMLElement>("[data-inspector]");
const receiptRail = document.querySelector<HTMLDivElement>("[data-receipts]");
const createForm = document.querySelector<HTMLFormElement>("[data-create-form]");
const operateForm = document.querySelector<HTMLFormElement>("[data-operate-form]");

let walletAddress = "";
let writeContract: Contract | null = null;
let jobs: JobRecord[] = [];
let activeJobId = 0;

function shortHash(value: string, head = 8, tail = 6) {
  if (!value) return "none";
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

function setStatus(message: string) {
  if (statusNode) statusNode.textContent = message;
}

function stateLabel(state: number) {
  return stateLabels[state] ?? `State ${state}`;
}

function formatTime(timestamp: number) {
  if (!timestamp) return "not set";
  const millis = timestamp > 10_000_000_000 ? timestamp : timestamp * 1000;
  const diff = millis - Date.now();
  if (diff <= 0) return "expired";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h left`;
  return `${Math.floor(hours / 24)}d left`;
}

function escapeHtml(value: string | number | bigint | boolean) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function readFormValue(form: HTMLFormElement, key: string) {
  return String(new FormData(form).get(key) ?? "").trim();
}

function readFormNumber(form: HTMLFormElement, key: string) {
  return Number(readFormValue(form, key));
}

async function ensureWallet() {
  if (!window.ethereum) throw new Error("Wallet extension not found.");
  if (!contractAddress) throw new Error("TaskForge contract address is not configured.");
  await window.ethereum.request({ method: "eth_requestAccounts" });
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? Number((error as { code: unknown }).code) : 0;
    if (code !== 4902) throw error;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: chainHex,
          chainName: "Ritual Testnet",
          nativeCurrency: { name: "RITUAL", symbol: "RITUAL", decimals: 18 },
          rpcUrls: [rpcUrl],
          blockExplorerUrls: ["https://explorer.ritualfoundation.org/"]
        }
      ]
    });
  }
  const browserProvider = new BrowserProvider(window.ethereum);
  const signer = await browserProvider.getSigner();
  walletAddress = await signer.getAddress();
  writeContract = new Contract(contractAddress, taskForgeAbi, signer);
  if (connectButton) connectButton.textContent = shortHash(walletAddress, 6, 4);
  setStatus(`Wallet connected: ${shortHash(walletAddress, 6, 4)}`);
  return writeContract;
}

async function getWriteContract() {
  return writeContract ?? ensureWallet();
}

async function readJob(jobId: number): Promise<JobRecord | null> {
  if (!readContract) return null;
  const job = await readContract.getJob(jobId);
  if (Number(job.state) === 0 || job.creator === ZeroAddress) return null;
  return {
    id: jobId,
    creator: job.creator,
    agent: job.agent,
    specHash: job.specHash,
    resultHash: job.resultHash,
    resultUri: job.resultUri,
    reward: job.reward,
    bond: job.bond,
    minBond: job.minBond,
    deadline: Number(job.deadline),
    state: Number(job.state)
  };
}

async function loadJobs() {
  if (!readContract) {
    jobs = [];
    activeJobId = 0;
    setStatus("No TaskForge contract address configured.");
    render();
    return;
  }

  setStatus("Reading TaskForge contract...");
  const nextJobId = Number(await readContract.nextJobId());
  const records = await Promise.all(Array.from({ length: Math.max(0, nextJobId - 1) }, (_, index) => readJob(index + 1)));
  jobs = records.filter((record): record is JobRecord => Boolean(record));
  if (!jobs.some((job) => job.id === activeJobId)) activeJobId = jobs[0]?.id ?? 0;
  setStatus(`${jobs.length} onchain job${jobs.length === 1 ? "" : "s"} loaded.`);
  render();
}

function renderJobs() {
  if (!jobList || !inspector) return;
  if (!jobs.length) {
    jobList.innerHTML = `
      <div class="empty-state">
        <strong>No onchain jobs found.</strong>
        <span>${contractAddress ? "Connect a wallet and create the first TaskForge job." : "Deploy TaskForge and set VITE_TASKFORGE_ADDRESS to enable live reads."}</span>
      </div>
    `;
    inspector.innerHTML = `
      <span class="status">Waiting</span>
      <h3>Live contract required</h3>
      <p class="muted">This panel only shows jobs returned by TaskForge.getJob.</p>
      <code>${escapeHtml(contractAddress || "VITE_TASKFORGE_ADDRESS is empty")}</code>
    `;
    return;
  }

  jobList.innerHTML = jobs
    .map(
      (job) => `
        <button class="job-card ${activeJobId === job.id ? "active" : ""}" type="button" data-job="${job.id}">
          <span>TF-${escapeHtml(job.id)}</span>
          <strong>${escapeHtml(stateLabel(job.state))} job</strong>
          <small>${escapeHtml(formatEther(job.reward))} RITUAL / ${escapeHtml(formatTime(job.deadline))}</small>
        </button>
      `
    )
    .join("");

  const activeJob = jobs.find((job) => job.id === activeJobId) ?? jobs[0];
  inspector.innerHTML = `
    <span class="status">${escapeHtml(stateLabel(activeJob.state))}</span>
    <h3>TaskForge job #${escapeHtml(activeJob.id)}</h3>
    <dl>
      <div><dt>Reward</dt><dd>${escapeHtml(formatEther(activeJob.reward))} RITUAL</dd></div>
      <div><dt>Min bond</dt><dd>${escapeHtml(formatEther(activeJob.minBond))} RITUAL</dd></div>
      <div><dt>Agent</dt><dd>${escapeHtml(activeJob.agent === ZeroAddress ? "unclaimed" : shortHash(activeJob.agent))}</dd></div>
      <div><dt>Deadline</dt><dd>${escapeHtml(formatTime(activeJob.deadline))}</dd></div>
    </dl>
    <code>spec ${escapeHtml(shortHash(activeJob.specHash, 12, 10))}</code>
    <code>result ${escapeHtml(activeJob.resultHash === "0x0000000000000000000000000000000000000000000000000000000000000000" ? "not submitted" : shortHash(activeJob.resultHash, 12, 10))}</code>
  `;

  document.querySelectorAll<HTMLButtonElement>("[data-job]").forEach((button) => {
    button.addEventListener("click", () => {
      activeJobId = Number(button.dataset.job ?? 0);
      render();
    });
  });
}

function renderReceipts() {
  if (!receiptRail) return;
  if (!jobs.length) {
    receiptRail.innerHTML = `
      <div class="empty-state">
        <strong>No job receipts yet.</strong>
        <span>Rows appear here only after jobs exist in TaskForge storage.</span>
      </div>
    `;
    return;
  }
  receiptRail.innerHTML = jobs
    .flatMap((job) => {
      const rows = [
        ["JobCreated", `creator ${shortHash(job.creator)}`, job.specHash],
        job.agent !== ZeroAddress ? ["JobClaimed", `agent ${shortHash(job.agent)}`, job.agent] : null,
        job.resultHash !== "0x0000000000000000000000000000000000000000000000000000000000000000"
          ? ["ResultSubmitted", job.resultUri || "result hash anchored", job.resultHash]
          : null,
        job.state >= 4 ? [stateLabel(job.state), `job #${job.id}`, job.specHash] : null
      ];
      return rows.filter((row): row is string[] => Boolean(row));
    })
    .map(
      ([event, detail, hash], index) => `
        <article>
          <span>${String(index + 1).padStart(2, "0")}</span>
          <strong>${escapeHtml(event)}</strong>
          <p>${escapeHtml(detail)}</p>
          <code>${escapeHtml(shortHash(hash, 12, 10))}</code>
        </article>
      `
    )
    .join("");
}

function render() {
  renderJobs();
  renderReceipts();
  const count = jobs.length;
  if (jobCountNode) jobCountNode.textContent = String(count);
  if (meterNode) meterNode.style.width = `${Math.min(100, count * 20)}%`;
}

async function submitTx(form: HTMLFormElement, action: () => Promise<{ hash: string; wait: () => Promise<unknown> }>) {
  const button = form.querySelector<HTMLButtonElement>("button[type='submit'], button[data-pending]");
  const previous = button?.textContent ?? "";
  try {
    if (button) {
      button.disabled = true;
      button.textContent = "Waiting for wallet...";
    }
    const tx = await action();
    setStatus(`Transaction sent: ${shortHash(tx.hash, 8, 6)}`);
    if (button) button.textContent = "Confirming...";
    await tx.wait();
    await loadJobs();
  } catch (error) {
    setStatus(error instanceof Error ? error.message.slice(0, 160) : "Transaction failed.");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = previous;
    }
  }
}

connectButton?.addEventListener("click", () => {
  ensureWallet().catch((error) => setStatus(error instanceof Error ? error.message : "Wallet connection failed."));
});

refreshButton?.addEventListener("click", () => {
  loadJobs().catch((error) => setStatus(error instanceof Error ? error.message : "Refresh failed."));
});

createForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const specText = readFormValue(createForm, "specText");
  const reward = parseEther(readFormValue(createForm, "reward") || "0");
  const minBond = parseEther(readFormValue(createForm, "minBond") || "0");
  const minutes = Math.max(1, readFormNumber(createForm, "deadlineMinutes"));
  submitTx(createForm, async () => {
    const latest = await readProvider.getBlock("latest");
    const timestamp = BigInt(latest?.timestamp ?? 0);
    const scale = timestamp > 10_000_000_000n ? 1_000n : 1n;
    const deadline = timestamp + BigInt(minutes * 60) * scale;
    return (await getWriteContract()).createJob(keccak256(toUtf8Bytes(specText)), deadline, minBond, { value: reward });
  });
});

operateForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const submitter = event.submitter as HTMLButtonElement | null;
  const action = submitter?.value ?? "";
  if (submitter) submitter.dataset.pending = "true";
  const jobId = readFormNumber(operateForm, "jobId");
  const amount = readFormValue(operateForm, "amount");
  const note = readFormValue(operateForm, "note");
  submitTx(operateForm, async () => {
    const contract = await getWriteContract();
    if (action === "claim") return contract.claimJob(jobId, { value: parseEther(amount || "0") });
    if (action === "submit") return contract.submitResult(jobId, keccak256(toUtf8Bytes(note || `result:${jobId}`)), note);
    if (action === "accept") return contract.acceptResult(jobId);
    if (action === "dispute") return contract.disputeResult(jobId, keccak256(toUtf8Bytes(note || `dispute:${jobId}`)));
    if (action === "refund") return contract.refundExpiredJob(jobId);
    if (action === "slash") return contract.slashAbandonedJob(jobId);
    throw new Error("Unknown action.");
  }).finally(() => {
    if (submitter) delete submitter.dataset.pending;
  });
});

window.ethereum?.on?.("accountsChanged", () => {
  walletAddress = "";
  writeContract = null;
  if (connectButton) connectButton.textContent = "Connect Wallet";
  setStatus("Wallet account changed.");
});

window.ethereum?.on?.("chainChanged", () => {
  window.location.reload();
});

loadJobs().catch((error) => {
  setStatus(error instanceof Error ? error.message : "Could not read TaskForge.");
  render();
});
