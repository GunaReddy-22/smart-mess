import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { StaffProfile } from '../../types/api';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { Banner } from '../../components/ui/Banner';

export const AdminLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ staff: StaffProfile }>('/api/staff/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (res.staff.role === 'OCW_ADMIN') {
        navigate('/admin/roster');
      } else {
        navigate('/vendor');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-[420px] rounded-surface bg-white border border-[#D8E0E8] p-7 shadow-sm">
        <div className="mb-6">
          <div className="flex items-center gap-3">
            <img
              src="/nitdelhi-logo.png"
              alt="NIT Delhi logo"
              className="h-10 w-10 object-contain shrink-0"
            />
            <div className="leading-tight">
              <p className="font-signage text-[17px] text-ink">NIT Delhi Mess Facility</p>
              <p className="text-[12px] text-ink-soft">Office of the Chief Warden</p>
            </div>
          </div>
          <h1 className="mt-4 font-signage text-[28px] leading-tight text-ink">OCW &amp; staff sign in</h1>
          <p className="mt-1 text-[14px] text-ink-soft">
            Sign in with your Office of the Chief Warden or mess vendor credentials.
          </p>
        </div>

        {error && (
          <div className="mb-4">
            <Banner tone="error">{error}</Banner>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Field
            label="Username"
            placeholder="ocw_admin"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
          />
          <Field
            label="Password"
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          <div className="pt-2">
            <Button type="submit" fullWidth disabled={loading || !username.trim() || !password}>
              {loading ? 'Signing in...' : 'Sign in'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
