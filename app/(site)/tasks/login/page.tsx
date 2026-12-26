"use client";

import { useState } from "react";
import { FiArrowRight } from "react-icons/fi";
import styles from "./login.module.css";

export default function PrivateLogin() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/tasks/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        const next = new URLSearchParams(window.location.search).get("next");
        // Only Research paths are accepted; never redirect to an arbitrary URL.
        const destination = next && /^\/research(?:\/[^\\?#]*)?$/.test(next) && !next.includes("..") ? next : "/tasks";
        window.location.replace(destination);
        return;
      }
      const j = await res.json().catch(() => ({}));
      setError(j.error ?? `Error ${res.status}`);
    } catch (err) {
      setError(`Network error: ${(err as Error).message}`);
    }
    setBusy(false);
  }

  return (
    <div className={styles.login}>
      <h1>Oh oh, it’s private in here.</h1>
      <form onSubmit={submit} aria-busy={busy}>
        <div className={styles.field}>
        <input
          type="password"
          name="password"
          autoFocus
          autoComplete="current-password"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          aria-label="Password"
          aria-invalid={!!error}
          aria-describedby={error ? "private-login-error" : undefined}
        />
        <button type="submit" disabled={busy || !password.trim()} aria-label={busy ? "Signing in" : "Unlock private pages"} title="Unlock">
          {busy ? <span aria-hidden="true">…</span> : <FiArrowRight size={20} aria-hidden="true" />}
        </button>
        </div>
        {error && <p id="private-login-error" role="alert">{error}</p>}
      </form>
    </div>
  );
}
