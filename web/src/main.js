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
const CONTRACT_ID = "CCLMVETAYYGDXHLXWRS2GVXAMMOUCLQJUUKWVRQXOSYMXCM64OVQCULM";
const OWNER = "GAJG2CTQGG5WAOQNEEYJNRMXFZ3BHLAGACFCTOGXQQ44UZDUCBX4WJHV";
const RPC_URL = "https://soroban-testnet.stellar.org";
const EXPLORER = "https://stellar.expert/explorer/testnet";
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
let firstRender = true;
const displayed = { total: 0, count: 0 };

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
          txHash: ev.txHash,
        });
        fresh++;
      } catch (e) {
        console.warn("skip event", e);
      }
    }
    if (fresh > 0) {
      renderFeed(true);
      shakeJar();
    }
    document.querySelector("#sync-dot")?.classList.add("live");
  } catch (e) {
    console.warn("event poll failed", e);
    document.querySelector("#sync-dot")?.classList.remove("live");
  }
}

// ---------- UI ----------
const app = document.querySelector("#app");

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
function fmtXlm(stroops) {
  return fmt.format(Number(stroops) / 1e7);
}
function short(a) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

function render() {
  app.innerHTML = `
    <div class="wrap ${firstRender ? "reveal" : ""}">
      <header class="masthead">
        <p class="kicker">Stellar Dojo · Journey to Mastery · <b>Level 2 — Yellow Belt</b></p>
        <h1>Tip<br />Jar <span class="jar" id="jar">🫙</span></h1>
        <div class="beltline" role="presentation"></div>
        <p class="lede">Every tip travels through a <a href="${EXPLORER}/contract/${CONTRACT_ID}" target="_blank" rel="noreferrer">Soroban smart contract</a> on Stellar testnet — recorded on-chain, streamed back live from contract events.</p>
      </header>

      <section class="stats" aria-label="On-chain totals">
        <div class="stat"><output id="stat-total">0</output><label>XLM tipped</label></div>
        <div class="stat"><output id="stat-count">0</output><label>tips on-chain</label></div>
        <div class="stat">
          <output><a href="${EXPLORER}/contract/${CONTRACT_ID}" target="_blank" rel="noreferrer">${short(CONTRACT_ID)}</a></output>
          <label>the contract</label>
        </div>
      </section>

      <div class="stage">
        <div>
          <section class="panel">
            <h2>Wallet</h2>
            ${
              address
                ? `<p class="addr" title="${address}">${short(address)} <span class="muted small">· ${walletName}</span></p>
                   <p class="small">Balance <strong id="wallet-balance">…</strong></p>
                   <button id="disconnect" class="ghost">Disconnect</button>`
                : `<p class="muted">Freighter, xBull, Albedo, Lobstr, Hana, Rabet — pick any.</p>
                   <button id="connect">Connect wallet</button>`
            }
          </section>

          <section class="panel">
            <h2>Send a tip</h2>
            <form id="tip-form">
              <label><span>Amount · XLM</span>
                <input id="tip-amount" required type="number" min="0.0000001" step="any" value="5" />
              </label>
              <label><span>Message</span>
                <input id="tip-message" maxlength="200" placeholder="keep building ✨" title="Up to 200 characters — enforced on-chain too" />
              </label>
              <button ${address ? "" : "disabled"}>Tip through the contract</button>
            </form>
            <p class="status" id="tip-status" role="status"></p>
          </section>
        </div>

        <section class="panel">
          <div class="feedhead">
            <h2>Live tips</h2>
            <span id="sync-dot" title="polling on-chain events"></span>
          </div>
          <ul id="feed"><li class="muted">Listening for on-chain events…</li></ul>
        </section>
      </div>

      <footer class="belts">
        <i style="--b:#f2f0e9" class="on"></i>
        <i style="--b:#ffd42d" class="on"></i>
        <i style="--b:#ff9d2d"></i>
        <i style="--b:#57d364"></i>
        <i style="--b:#4aa3ff"></i>
        <i style="--b:#666"></i>
        <span>yellow belt · built by <a href="https://github.com/AdityaWisnuu/stellar-yellow-belt" style="color:var(--paper)">AdityaWisnuu</a></span>
      </footer>
    </div>
  `;
  firstRender = false;
  wire();
  refreshStats();
  refreshBalance();
  renderFeed();
}

function shakeJar() {
  const jar = document.querySelector("#jar");
  if (!jar) return;
  jar.classList.remove("shake");
  void jar.offsetWidth;
  jar.classList.add("shake");
}

function countUp(el, from, to, format) {
  const t0 = performance.now();
  const dur = 700;
  const tick = (t) => {
    const p = Math.min((t - t0) / dur, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = format(from + (to - from) * eased);
    if (p < 1) requestAnimationFrame(tick);
    else el.classList.add("lit");
  };
  requestAnimationFrame(tick);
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
        <span class="amt">${fmtXlm(t.amount)} XLM</span> from
        <a href="${EXPLORER}/account/${t.from}" target="_blank" rel="noreferrer">${short(t.from)}</a><br />
        ${t.message ? `<q>${t.message}</q> · ` : ""}
        <a class="small" href="${EXPLORER}/tx/${t.txHash}" target="_blank" rel="noreferrer">tx ↗</a>
      </li>`
    )
    .join("");
}

async function refreshStats() {
  try {
    const [total, count] = await Promise.all([readCall("total"), readCall("count")]);
    const totalXlm = Number(total) / 1e7;
    const elT = document.querySelector("#stat-total");
    const elC = document.querySelector("#stat-count");
    if (elT && totalXlm !== displayed.total) {
      countUp(elT, displayed.total, totalXlm, (v) => fmt.format(v));
      displayed.total = totalXlm;
    }
    if (elC && Number(count) !== displayed.count) {
      countUp(elC, displayed.count, Number(count), (v) => Math.round(v));
      displayed.count = Number(count);
    }
  } catch (e) {
    console.warn("stats failed", e);
  }
}

async function refreshBalance() {
  if (!address) return;
  const bal = await xlmBalance(address);
  const el = document.querySelector("#wallet-balance");
  if (el) el.textContent = bal === null ? "not funded" : `${fmt.format(Number(bal))} XLM`;
}

function setStatus(msg, isError = false) {
  const el = document.querySelector("#tip-status");
  el.innerHTML = msg;
  el.className = `status ${isError ? "error" : "ok"}`;
}

// Terjemahkan kode error kontrak jadi pesan yang bisa dimengerti manusia.
const CONTRACT_ERRORS = {
  1: "Amount must be greater than zero.",
  2: "Message is too long — keep it under 200 characters.",
  3: "The jar owner can't tip their own jar.",
};

function friendlyError(err) {
  const m = String(err?.message ?? err).match(/Error\(Contract, #(\d+)\)/);
  if (m && CONTRACT_ERRORS[m[1]]) return CONTRACT_ERRORS[m[1]];
  if (/insufficient|underfunded|balance/i.test(String(err?.message)))
    return "Not enough XLM in the wallet for this tip.";
  return err.message;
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
      setStatus(`Failed: ${friendlyError(err)}`, true);
    } finally {
      btn.disabled = false;
    }
  });
}

render();
pollEvents();
setInterval(pollEvents, POLL_MS);
setInterval(refreshStats, POLL_MS * 2);
