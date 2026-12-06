import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";
import { useQuery } from "@tanstack/react-query";
import { getGoogleAuthStatus } from "../api/google";
import { ApiRequestError } from "../api/client";

function waitLabel(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const isRegister = mode === "register";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { login, register, error } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const oauthError = new URLSearchParams(location.search).get("oauth");
  const googleStatus = useQuery({ queryKey: ["google-auth-status"], queryFn: getGoogleAuthStatus, retry: false });
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  useEffect(() => {
    const retryAfter = error instanceof ApiRequestError ? error.retryAfterSeconds : null;
    if (retryAfter === null) { setRemainingSeconds(null); return; }
    const expiresAt = Date.now() + retryAfter * 1000;
    const update = () => setRemainingSeconds(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [error]);
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      if (isRegister) await register({ name, email, password }); else await login({ email, password });
      navigate("/dashboard");
    } catch { /* The context exposes the safe API error to the form. */ }
  }
  return <main className="auth-page"><section className="auth-card"><p className="eyebrow">RoleScout</p><h1>{isRegister ? "Create your account" : "Welcome back"}</h1><p className="muted">Find jobs that actually match you.</p><form onSubmit={handleSubmit}>{isRegister && <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} /></label>}<label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} /></label>{error && <p className="form-error" role="alert">{error.message}{remainingSeconds !== null && remainingSeconds > 0 && ` Try again in ${waitLabel(remainingSeconds)}.`}</p>}<button className="primary-button" type="submit">{isRegister ? "Create account" : "Log in"}</button></form>{googleStatus.data?.configured && <a className="secondary-button" href="/api/v1/auth/google/start">Continue with Google</a>}{googleStatus.isError && <p className="form-error" role="alert">Google sign-in status is unavailable. Try refreshing the page.</p>}{oauthError && oauthError !== "connected" && <p className="form-error" role="alert">{oauthError === "GOOGLE_LINK_REQUIRED" ? "Sign in with your password, then link Google in Settings." : "Google sign-in did not complete. Please try again."}</p>}<p className="muted">{isRegister ? "Already have an account?" : "New to RoleScout?"} <Link to={isRegister ? "/login" : "/register"} state={location.state}>{isRegister ? "Log in" : "Create an account"}</Link></p></section></main>;
}
