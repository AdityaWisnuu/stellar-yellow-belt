import "./style.css";
import {
  rpc,
  Horizon,
  TransactionBuilder,
  Networks,
  Contract,
  nativeToScVal,
  scValToNative,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import {
  StellarWalletsKit,
  Networks as KitNetworks,
} from "@creit.tech/stellar-wallets-kit";
import { FreighterModule } from "@creit.tech/stellar-wallets-kit/modules/freighter";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";
import { LobstrModule } from "@creit.tech/stellar-wallets-kit/modules/lobstr";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
import { RabetModule } from "@creit.tech/stellar-wallets-kit/modules/rabet";

// Kontrak tipjar yang sudah dideploy ke testnet (lihat README)
const CONTRACT_ID = "CDHJLRJHOZ7MNS4OEOOVFKYXRYKFV43AYNSD2V32B2KVPEGYYSJW7RP6";
const OWNER = "GAJG2CTQGG5WAOQNEEYJNRMXFZ3BHLAGACFCTOGXQQ44UZDUCBX4WJHV";
const RPC_URL = "https://soroban-testnet.stellar.org";
const EXPLORER = "https://stellar.expert/explorer/testnet";
const STROOPS = 10_000_000n;
const POLL_MS = 6000;

const server = new rpc.Server(RPC_URL);
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const contract = new Contract(CONTRACT_ID);

StellarWalletsKit.init({
  network: KitNetworks.TESTNET,
  modules: [
    new FreighterModule(),
    new xBullModule(),
    new AlbedoModule(),
    new LobstrModule(),
    new HanaModule(),
    new RabetModule(),
  ],
});

let address = null;
let walletName = null;

// ---------- read helpers ----------
async function readCall(method) {
  // simulasi read-only; pakai akun owner sebagai source dummy
  const account = await server.getAccount(OWNER);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`simulate ${method} failed`);
  return scValToNative(sim.result.retval);
}

async function xlmBalance(pubkey) {
  try {
    const account = await horizon.loadAccount(pubkey);
    return account.balances.find((b) => b.asset_type === "native").balance;
  } catch {
    return null;
  }
}

// ---------- events (real-time sync) ----------
const seenEvents = new Set();
const feed = [];

async function pollEvents() {
  try {
    const latest = await server.getLatestLedger();
    const startLedger = Math.max(latest.sequence - 6000, 1);
    const res = await server.getEvents({
      startLedger,
      filters: [{ type: "contract", contractIds: [CONTRACT_ID] }],
      limit: 100,
    });
    let fresh = 0;
    for (const ev of res.events ?? []) {
      if (seenEvents.has(ev.id)) continue;
      seenEvents.add(ev.id);
      try {
        const topics = ev.topic.map((t) => scValToNative(t));
        if (topics[0] !== "tip") continue;
        const [amount, message, count] = scValToNative(ev.value);
        feed.unshift({
          id: ev.id,
          from: topics[1],
          amount,
          message,
          count,
          ledger: ev.ledger,
          txHash: ev.txHash,
        });
        fresh++;
      } catch (e) {
        console.warn("skip event", e);
      }
    }
    if (fresh > 0) renderFeed(true);
    document.querySelector("#sync-dot")?.classList.add("live");
  } catch (e) {
    console.warn("event poll failed", e);
    document.querySelector("#sync-dot")?.classList.remove("live");
  }
}

// ---------- UI ----------
const app = document.querySelector("#app");

function fmtXlm(stroops) {
  return `${Number(stroops) / 1e7} XLM`;
}
function short(a) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

function render() {
  app.innerHTML = `
    <main>
      <header>
        <h1>🟡 Stellar Tip Jar</h1>
        <p>Yellow Belt — Soroban smart contract + multi-wallet + real-time on-chain events.
        <span class="pill">testnet</span></p>
      </header>

      <section class="card" id="stats">
        <div class="stat"><span id="stat-total">…</span><label>total tipped</label></div>
        <div class="stat"><span id="stat-count">…</span><label>tips</label></div>
        <div class="stat">
          <span><a href="${EXPLORER}/contract/${CONTRACT_ID}" target="_blank" rel="noreferrer">${short(CONTRACT_ID)}</a></span>
          <label>contract</label>
        </div>
      </section>

      <section class="card">
        <h2>Wallet</h2>
        ${
          address
            ? `<p class="addr" title="${address}">${short(address)} <span class="muted">via ${walletName}</span></p>
               <p>Balance: <strong id="wallet-balance">loading…</strong></p>
               <button id="disconnect" class="ghost">Disconnect</button>`
            : `<p>Connect any Stellar wallet — Freighter, xBull, Albedo, Lobstr, Hana, and more.</p>
               <button id="connect">Connect wallet</button>`
        }
      </section>

      <section class="card">
        <h2>Send a tip</h2>
        <form id="tip-form">
          <label>Amount (XLM)
            <input id="tip-amount" required type="number" min="0.0000001" step="any" value="5" />
          </label>
          <label>Message
            <input id="tip-message" maxlength="120" placeholder="keep building ✨" />
          </label>
          <button ${address ? "" : "disabled"}>Tip via smart contract</button>
        </form>
        <p id="tip-status"></p>
      </section>

      <section class="card">
        <h2>Live tips <span id="sync-dot" title="polling on-chain events"></span></h2>
        <ul id="feed"><li class="muted">Listening for on-chain events…</li></ul>
      </section>
    </main>
  `;
  wire();
  refreshStats();
  refreshBalance();
  renderFeed();
}

function renderFeed(flash = false) {
  const el = document.querySelector("#feed");
  if (!el) return;
  if (!feed.length) {
    el.innerHTML = `<li class="muted">No tips in the recent window yet.</li>`;
    return;
  }
  el.innerHTML = feed
    .map(
      (t, i) => `
      <li class="${flash && i === 0 ? "flash" : ""}">
        <strong>${fmtXlm(t.amount)}</strong> from
        <a href="${EXPLORER}/account/${t.from}" target="_blank" rel="noreferrer">${short(t.from)}</a>
        ${t.message ? `— “${t.message}”` : ""}
        <a class="muted" href="${EXPLORER}/tx/${t.txHash}" target="_blank" rel="noreferrer">tx ↗</a>
      </li>`
    )
    .join("");
}

async function refreshStats() {
  try {
    const [total, count] = await Promise.all([readCall("total"), readCall("count")]);
    const elT = document.querySelector("#stat-total");
    const elC = document.querySelector("#stat-count");
    if (elT) elT.textContent = fmtXlm(total);
    if (elC) elC.textContent = count;
  } catch (e) {
    console.warn("stats failed", e);
  }
}

async function refreshBalance() {
  if (!address) return;
  const bal = await xlmBalance(address);
  const el = document.querySelector("#wallet-balance");
  if (el) el.textContent = bal === null ? "not funded" : `${bal} XLM`;
}

function setStatus(msg, isError = false) {
  const el = document.querySelector("#tip-status");
  el.innerHTML = msg;
  el.className = isError ? "error" : "ok";
}

function wire() {
  document.querySelector("#connect")?.addEventListener("click", async () => {
    try {
      const res = await StellarWalletsKit.authModal();
      address = res.address;
      walletName = StellarWalletsKit.selectedModule?.productName ?? "wallet";
      render();
    } catch (e) {
      console.warn("connect cancelled", e);
    }
  });

  document.querySelector("#disconnect")?.addEventListener("click", async () => {
    await StellarWalletsKit.disconnect().catch(() => {});
    address = null;
    walletName = null;
    render();
  });

  document.querySelector("#tip-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const xlm = document.querySelector("#tip-amount").value;
      const message = document.querySelector("#tip-message").value.trim() || "🙌";
      const stroops = BigInt(Math.round(parseFloat(xlm) * 1e7));

      setStatus("Building transaction…");
      const account = await server.getAccount(address);
      const tx = new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          contract.call(
            "tip",
            nativeToScVal(address, { type: "address" }),
            nativeToScVal(stroops, { type: "i128" }),
            nativeToScVal(message, { type: "string" })
          )
        )
        .setTimeout(60)
        .build();

      setStatus("Simulating & preparing…");
      const prepared = await server.prepareTransaction(tx);

      setStatus("Waiting for wallet signature…");
      const { signedTxXdr } = await StellarWalletsKit.signTransaction(prepared.toXDR(), {
        address,
        networkPassphrase: Networks.TESTNET,
      });

      setStatus("Submitting…");
      const sent = await server.sendTransaction(
        TransactionBuilder.fromXDR(signedTxXdr, Networks.TESTNET)
      );
      if (sent.status === "ERROR") throw new Error(`submit error: ${JSON.stringify(sent.errorResult)}`);

      // tunggu sampai final
      let result = await server.getTransaction(sent.hash);
      for (let i = 0; i < 20 && result.status === "NOT_FOUND"; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        result = await server.getTransaction(sent.hash);
      }
      if (result.status !== "SUCCESS") throw new Error(`tx ${result.status}`);

      setStatus(
        `✅ Tipped! <a href="${EXPLORER}/tx/${sent.hash}" target="_blank" rel="noreferrer">View on explorer</a>`
      );
      refreshStats();
      refreshBalance();
      pollEvents();
    } catch (err) {
      setStatus(`Failed: ${err.message}`, true);
    } finally {
      btn.disabled = false;
    }
  });
}

render();
pollEvents();
setInterval(pollEvents, POLL_MS);
setInterval(refreshStats, POLL_MS * 2);
