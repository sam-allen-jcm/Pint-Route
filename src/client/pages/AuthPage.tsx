import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { SiteFooter } from "../components/SiteFooter";
import { UsernameField, usernameOk } from "../components/UsernameField";

/** Only allow redirects back into this app (no open redirects). */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { user, login, loginWithCode, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const justReset = params.get("reset") === "1";

  if (user) return <Navigate to={next} replace />;

  const isRegister = mode === "register";
  const switchTo = `${isRegister ? "/login" : "/register"}${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (isRegister) await register(name.trim(), email.trim(), password, username.trim().replace(/^@/, ""));
      else if (challenge) await loginWithCode(challenge, code.trim());
      else {
        const c = await login(email.trim(), password);
        if (c) {
          // Two-step login: ask for the authenticator code next.
          setChallenge(c);
          setBusy(false);
          return;
        }
      }
      navigate(next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      // An expired code step starts again from the password.
      if (challenge && (err as { status?: number }).status === 401 && /too long/.test((err as Error).message)) {
        setChallenge(null);
        setCode("");
      }
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <main className="page narrow">
        <header className="auth-header">
          <Link to="/" className="auth-brand">
            🍺 Pint Route
          </Link>
        </header>
        <section className="card">
          <h1 className="auth-title">Two-step login</h1>
          <p className="muted small auth-lead">
            Enter the 6-digit code from your authenticator app. Lost your phone? Use one of your recovery codes.
          </p>
          <form onSubmit={submit} className="stack" noValidate>
            <label className="field">
              <span>Code</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="text"
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={12}
                autoFocus
                required
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn btn-primary btn-block" disabled={busy || code.trim().length < 6}>
              {busy ? "Checking…" : "Log in"}
            </button>
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                setChallenge(null);
                setCode("");
                setError(null);
              }}
            >
              Start again
            </button>
          </form>
        </section>
        <SiteFooter />
      </main>
    );
  }

  return (
    <main className="page narrow">
      <header className="auth-header">
        <Link to="/" className="auth-brand">
          🍺 Pint Route
        </Link>
      </header>

      <section className="card">
        <h1 className="auth-title">{isRegister ? "Create your account" : "Welcome back"}</h1>
        {justReset && !isRegister && (
          <p className="notice small">Password changed. Log in with your new password and your two-step code.</p>
        )}
        <p className="muted small auth-lead">
          {isRegister
            ? "Save your crawls and pick them up on any device."
            : "Log in to see your crawls on this device."}
        </p>

        <form onSubmit={submit} className="stack" noValidate>
          {isRegister && (
            <label className="field">
              <span>Your name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                maxLength={40}
                required
              />
            </label>
          )}
          {isRegister && <UsernameField value={username} onChange={setUsername} />}
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <div className="password-row">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isRegister ? "new-password" : "current-password"}
                minLength={isRegister ? 8 : undefined}
                maxLength={200}
                required
              />
              <button
                type="button"
                className="text-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            {isRegister && <span className="hint">At least 8 characters</span>}
          </label>
          {!isRegister && (
            <Link to="/forgot-password" className="forgot-link">
              Forgot password?
            </Link>
          )}

          {isRegister && (
            <label className="check">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required />
              <span>
                I'm of legal drinking age where I live (18+ in the UK) and I agree to the{" "}
                <Link to="/terms" target="_blank">
                  Terms of Use
                </Link>{" "}
                and{" "}
                <Link to="/privacy" target="_blank">
                  Privacy Policy
                </Link>
                .
              </span>
            </label>
          )}

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <button
            className="btn btn-primary btn-block"
            disabled={
              busy || !email.trim() || !password || (isRegister && (!name.trim() || !agreed || !usernameOk(username)))
            }
          >
            {busy ? "One moment…" : isRegister ? "Create account" : "Log in"}
          </button>
        </form>
      </section>

      <p className="center-text">
        {isRegister ? "Already have an account? " : "New to Pint Route? "}
        <Link to={switchTo}>{isRegister ? "Log in" : "Create an account"}</Link>
      </p>
      <p className="center-text small muted">
        <Link to="/">Continue without an account</Link>
      </p>
      <SiteFooter />
    </main>
  );
}
