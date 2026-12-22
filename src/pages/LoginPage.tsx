import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ShieldCheck,
  Lock,
  Mail,
  User,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';
import { PageContainer } from '../components/PageContainer';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { authService } from '../services/authService';

type AuthMode = 'signin' | 'signup' | 'forgot';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Active Screen Mode
  const [mode, setMode] = useState<AuthMode>('signin');

  // Sign In Form States
  const [signInEmail, setSignInEmail] = useState('');
  const [signInPassword, setSignInPassword] = useState('');

  // Sign Up Form States
  const [signUpName, setSignUpName] = useState('');
  const [signUpEmail, setSignUpEmail] = useState('');
  const [signUpPassword, setSignUpPassword] = useState('');
  const [signUpConfirmPassword, setSignUpConfirmPassword] = useState('');

  // Forgot Password Form States
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');

  // Status & Error Messages
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const clearFeedback = () => setFeedback(null);

  // 1. Handle Sign In (Email + Password)
  const handleSignInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (!signInEmail.trim() || !signInPassword) {
      setFeedback({ type: 'error', text: 'Please enter both your email and password.' });
      return;
    }

    const res = authService.loginUser(signInEmail, signInPassword);
    if (!res.success) {
      setFeedback({ type: 'error', text: res.message });
      return;
    }

    setFeedback({ type: 'success', text: 'Welcome back! Redirecting to dashboard...' });
    redirectTimerRef.current = setTimeout(() => {
      navigate('/dashboard');
    }, 600);
  };

  // 2. Handle Sign Up (Name optional + Email + Password)
  const handleSignUpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const cleanEmail = signUpEmail.trim();
    if (!cleanEmail || !signUpPassword) {
      setFeedback({ type: 'error', text: 'Please enter your email and password.' });
      return;
    }

    if (authService.findUserByEmail(cleanEmail)) {
      setFeedback({ type: 'error', text: 'An account with this email already exists. Please Sign In.' });
      return;
    }

    if (signUpPassword.length < 6) {
      setFeedback({ type: 'error', text: 'Password must be at least 6 characters long.' });
      return;
    }

    if (signUpPassword !== signUpConfirmPassword) {
      setFeedback({ type: 'error', text: 'Passwords do not match. Please re-enter.' });
      return;
    }

    authService.registerUser({
      name: signUpName,
      email: cleanEmail,
      password: signUpPassword,
    });

    setFeedback({ type: 'success', text: 'Account created successfully! Taking you to dashboard...' });
    redirectTimerRef.current = setTimeout(() => {
      navigate('/dashboard');
    }, 600);
  };

  // 3. Handle Reset Password (Email + New Password)
  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail) {
      setFeedback({ type: 'error', text: 'Please enter your registered email address.' });
      return;
    }

    if (forgotNewPassword.length < 6) {
      setFeedback({ type: 'error', text: 'New password must be at least 6 characters long.' });
      return;
    }

    if (forgotNewPassword !== forgotConfirmPassword) {
      setFeedback({ type: 'error', text: 'Passwords do not match. Please re-enter.' });
      return;
    }

    const res = authService.resetPassword(cleanEmail, forgotNewPassword);
    if (!res.success) {
      setFeedback({ type: 'error', text: res.message });
      return;
    }

    setFeedback({ type: 'success', text: res.message });
    setSignInEmail(cleanEmail);
    setSignInPassword('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setMode('signin');
  };

  return (
    <PageContainer
      tagline="Account Authentication"
      title="Emotia Portal"
      subtitle="Sign in or create an account with your email and password."
      maxWidth="max-w-4xl"
    >
      <div className="space-y-6 pt-2 max-w-md mx-auto">
        {/* Navigation Tabs (Sign In vs Sign Up) */}
        {(mode === 'signin' || mode === 'signup') && (
          <div className="flex rounded-2xl bg-white/[0.04] p-1 border border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                clearFeedback();
              }}
              className={`flex-1 py-2 text-xs font-mono font-semibold rounded-xl transition cursor-pointer ${
                mode === 'signin'
                  ? 'bg-[#4F8CFF] text-white shadow-glow-sm'
                  : 'text-[#8C9AB5] hover:text-[#F4F7FF]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                clearFeedback();
              }}
              className={`flex-1 py-2 text-xs font-mono font-semibold rounded-xl transition cursor-pointer ${
                mode === 'signup'
                  ? 'bg-[#4F8CFF] text-white shadow-glow-sm'
                  : 'text-[#8C9AB5] hover:text-[#F4F7FF]'
              }`}
            >
              Sign Up
            </button>
          </div>
        )}

        {/* Dynamic Feedback Message */}
        {feedback && (
          <div
            className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2.5 ${
              feedback.type === 'error'
                ? 'bg-[#F87171]/10 border-[#F87171]/30 text-[#F87171]'
                : 'bg-[#4ADE80]/10 border-[#4ADE80]/30 text-[#4ADE80]'
            }`}
          >
            {feedback.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{feedback.text}</span>
          </div>
        )}

        <GlassCard className="p-7 space-y-6 border-white/10 shadow-2xl">
          {/* 1. SIGN IN */}
          {mode === 'signin' && (
            <form onSubmit={handleSignInSubmit} className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-[#F4F7FF]">Sign In</h3>
                <p className="text-xs text-[#8C9AB5]">
                  Enter your email and password to access your dashboard.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Email Address
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="email"
                    value={signInEmail}
                    onChange={(e) => setSignInEmail(e.target.value)}
                    required
                    autoComplete="email"
                    placeholder="e.g. shristy@emotia.ai"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Password
                </label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="password"
                    value={signInPassword}
                    onChange={(e) => setSignInPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition font-mono"
                  />
                </div>
              </div>

              <Button size="lg" type="submit" className="w-full mt-2 shadow-glow-sm">
                Sign In <ArrowRight size={16} />
              </Button>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(signInEmail);
                    setMode('forgot');
                    clearFeedback();
                  }}
                  className="text-xs text-[#49D6FF] hover:underline font-mono cursor-pointer"
                >
                  Forgot Password? Reset Password →
                </button>
              </div>
            </form>
          )}

          {/* 2. SIGN UP */}
          {mode === 'signup' && (
            <form onSubmit={handleSignUpSubmit} className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-[#F4F7FF]">Create Account</h3>
                <p className="text-xs text-[#8C9AB5]">
                  Sign up instantly with your email and password.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Full Name (Optional)
                </label>
                <div className="relative">
                  <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="text"
                    value={signUpName}
                    onChange={(e) => setSignUpName(e.target.value)}
                    autoComplete="name"
                    placeholder="e.g. Shristy Sharma"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Email Address
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="email"
                    value={signUpEmail}
                    onChange={(e) => setSignUpEmail(e.target.value)}
                    required
                    autoComplete="email"
                    placeholder="e.g. name@example.com"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Password
                </label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="password"
                    value={signUpPassword}
                    onChange={(e) => setSignUpPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="password"
                    value={signUpConfirmPassword}
                    onChange={(e) => setSignUpConfirmPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    placeholder="Re-enter password"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition font-mono"
                  />
                </div>
              </div>

              <Button size="lg" type="submit" className="w-full mt-2 shadow-glow-sm">
                Create Account <ArrowRight size={16} />
              </Button>
            </form>
          )}

          {/* 3. FORGOT / RESET PASSWORD */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-[#F4F7FF]">Reset Password</h3>
                <p className="text-xs text-[#8C9AB5]">
                  Enter your registered email and choose a new password.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Registered Email
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    required
                    autoComplete="email"
                    placeholder="e.g. shristy@emotia.ai"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  New Password
                </label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="password"
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-[#8C9AB5] uppercase tracking-wider">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C9AB5]" />
                  <input
                    type="password"
                    value={forgotConfirmPassword}
                    onChange={(e) => setForgotConfirmPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                    className="w-full bg-[#060B18]/70 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition font-mono"
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setMode('signin');
                    clearFeedback();
                  }}
                  className="gap-1.5"
                >
                  <ArrowLeft size={16} /> Back
                </Button>
                <Button size="lg" type="submit" className="flex-1 shadow-glow-sm">
                  Update Password <CheckCircle2 size={16} />
                </Button>
              </div>
            </form>
          )}
        </GlassCard>

        {/* Security Assurance footer */}
        <div className="flex items-center justify-center gap-2 text-xs text-[#8C9AB5] font-mono">
          <ShieldCheck size={14} className="text-[#4ADE80]" />
          <span>On-Device Credential Storage</span>
        </div>
      </div>
    </PageContainer>
  );
};
