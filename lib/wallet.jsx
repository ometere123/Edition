"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { getWallets } from "@wallet-standard/app";
import { api, b64, un64, short } from "./api";
import { Dialog } from "../components/Dialog";
const C = createContext(null);
const chain = "solana:mainnet";
function supported(w) {
  return (
    w.chains.includes(chain) &&
    w.features["standard:connect"] &&
    w.features["solana:signMessage"]
  );
}
export function WalletProvider({ children }) {
  const [wallets, setWallets] = useState([]),
    [active, setActive] = useState(null),
    [session, setSession] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [picker, setPicker] = useState(false);
  const operation = useRef(0);
  const state = useRef({ active: null, session: null });
  state.current = { active, session };
  useEffect(() => {
    const registry = getWallets();
    const refresh = () => setWallets(registry.get().filter(supported));
    refresh();
    const a = registry.on("register", refresh),
      b = registry.on("unregister", refresh);
    return () => {
      a();
      b();
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    const stop = active.wallet.features["standard:events"]?.on(
      "change",
      (e) => {
        if (
          e.accounts &&
          !e.accounts.some((a) => a.address === active.account.address)
        ) {
          const previous = state.current.session;
          operation.current++;
          state.current = { active: null, session: null };
          setSession(null);
          setActive(null);
          setError("Wallet account changed. Connect again.");
          if (previous)
            api("/v1/auth/logout", {
              method: "POST",
              token: previous.token,
              body: {},
            }).catch(() => {});
        }
      },
    );
    return () => stop?.();
  }, [active]);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        setSession(null);
        setError("Sign-in expired. Verify your wallet again.");
      },
      Math.max(0, session.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session]);
  async function connect(wallet) {
    setBusy(true);
    setError("");
    try {
      const result = await wallet.features["standard:connect"].connect();
      const account = result.accounts.find((a) => a.chains.includes(chain));
      if (!account)
        throw Error("Switch to a Solana mainnet-capable wallet account.");
      operation.current++;
      setActive({ wallet, account });
      setSession(null);
      setPicker(false);
    } catch (e) {
      setError(e.message || "Wallet connection declined.");
    } finally {
      setBusy(false);
    }
  }
  async function signIn() {
    if (!active) {
      setPicker(true);
      return null;
    }
    setBusy(true);
    setError("");
    const current = active,
      attempt = ++operation.current;
    try {
      const c = await api("/v1/auth/challenge", {
        method: "POST",
        body: { wallet: current.account.address },
      });
      const signed = await current.wallet.features[
        "solana:signMessage"
      ].signMessage({
        account: current.account,
        message: new TextEncoder().encode(c.message),
      });
      if (!signed[0]?.signature) throw Error("No signature returned.");
      const s = await api("/v1/auth/verify", {
        method: "POST",
        body: { id: c.id, signature: b64(signed[0].signature) },
      });
      if (
        operation.current !== attempt ||
        state.current.active?.account.address !== s.wallet
      ) {
        void api("/v1/auth/logout", {
          method: "POST",
          token: s.token,
          body: {},
        }).catch(() => {});
        throw Error("Wallet changed during sign-in.");
      }
      setSession(s);
      return s;
    } catch (e) {
      setError(e.message || "Sign-in declined.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    const old = state.current;
    operation.current++;
    state.current = { active: null, session: null };
    setSession(null);
    setActive(null);
    setPicker(false);
    if (old.session)
      await api("/v1/auth/logout", {
        method: "POST",
        token: old.session.token,
        body: {},
      }).catch(() => {});
    try {
      await old.active?.wallet.features["standard:disconnect"]?.disconnect();
    } catch {}
  }
  async function signTransaction(base64) {
    const current = state.current;
    const a = current.active;
    if (!current.session || !a || current.session.wallet !== a.account.address)
      throw Error("Verify your wallet first.");
    const f = a.wallet.features["solana:signTransaction"];
    if (!f)
      throw Error(
        "This wallet cannot sign an unsigned transaction. Use a compatible Phantom or Solflare account.",
      );
    const bytes = un64(base64);
    const signed = await f.signTransaction({
      account: a.account,
      chain,
      transaction: bytes,
    });
    if (
      state.current.active?.account.address !== a.account.address ||
      state.current.session?.token !== current.session.token
    )
      throw Error("Wallet changed while signing. Nothing was submitted.");
    if (!signed[0]?.signedTransaction)
      throw Error("Signature declined. Nothing was submitted.");
    return b64(signed[0].signedTransaction);
  }
  return (
    <C.Provider
      value={{
        wallets,
        active,
        session,
        busy,
        error,
        connect,
        signIn,
        disconnect,
        signTransaction,
        openPicker: () => setPicker(true),
      }}
    >
      {children}
      {picker && (
        <Dialog
          labelledBy="wallet-title"
          close="Close wallet selection"
          onClose={() => setPicker(false)}
          locked={busy}
        >
          <p className="eyebrow">YOUR KEYS, YOUR CHOICE</p>
          <h2 id="wallet-title">Connect a wallet</h2>
          <p>
            Connect to a Solana mainnet account. Connecting alone does not sign
            a message or transaction.
          </p>
          {wallets.length ? (
            wallets.map((w) => (
              <button
                type="button"
                className="wallet-choice"
                key={w.name}
                disabled={busy}
                onClick={() => connect(w)}
              >
                {w.icon && <img src={w.icon} alt="" width="24" height="24" />}
                <span>{w.name}</span>
                <span>→</span>
              </button>
            ))
          ) : (
            <p className="notice">
              No compatible wallet detected. Open Edition inside Phantom or
              Solflare's in-app browser, or install a compatible desktop
              extension.
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </Dialog>
      )}
    </C.Provider>
  );
}
export const useWallet = () => useContext(C);
export function WalletButton() {
  const w = useWallet();
  return w.active ? (
    <div className="wallet-inline">
      <button
        type="button"
        className="button small secondary"
        onClick={() => w.disconnect()}
        aria-label="Disconnect wallet"
        title="Disconnect wallet"
      >
        {short(w.active.account.address)} <span aria-hidden="true">×</span>
      </button>
      {!w.session && (
        <button
          type="button"
          className="button small"
          onClick={w.signIn}
          disabled={w.busy}
        >
          Verify wallet
        </button>
      )}
    </div>
  ) : (
    <button type="button" className="button small" onClick={w.openPicker}>
      Connect wallet <span aria-hidden="true">→</span>
    </button>
  );
}
export function WalletGate({
  children,
  reason = "Verify wallet ownership to continue.",
}) {
  const w = useWallet();
  if (w.session) return children;
  return (
    <div className="notice">
      <strong>{reason}</strong>
      <p>Signing in is free. It signs a text message, not a payment.</p>
      <button
        type="button"
        className="button"
        disabled={w.busy}
        onClick={w.active ? w.signIn : w.openPicker}
      >
        {w.busy
          ? "Waiting for wallet…"
          : w.active
            ? "Verify wallet"
            : "Connect wallet"}
      </button>
      {w.error && (
        <p role="alert" className="error">
          {w.error}
        </p>
      )}
    </div>
  );
}
