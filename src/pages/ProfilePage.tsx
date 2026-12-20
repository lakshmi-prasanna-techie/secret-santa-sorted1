import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { LogOut, Trash2 } from 'lucide-react';
import { apiFetch, formatDate } from '../api.ts';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import type { UserInfo } from '../types.ts';

interface ProfilePageProps {
  user: UserInfo;
  onUserUpdated: (user: UserInfo) => void;
  onLogout: () => Promise<void>;
}

export function ProfilePage({ user, onUserUpdated, onLogout }: ProfilePageProps) {
  const [name, setName] = useState(user.name);
  useEffect(() => {
    setName(user.name);
  }, [user.id, user.name]);
  const [savingName, setSavingName] = useState(false);
  const [nameMsg, setNameMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);
  const [passMsg, setPassMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [deletePassword, setDeletePassword] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleSaveName(e: FormEvent) {
    e.preventDefault();
    setNameMsg(null);
    setSavingName(true);
    try {
      const res = await apiFetch<{ user: UserInfo }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      });
      onUserUpdated({ ...user, name: res.user.name });
      setNameMsg({ type: 'success', text: 'Your profile name has been updated.' });
    } catch (err) {
      setNameMsg({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update name.' });
    } finally {
      setSavingName(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPassMsg(null);
    if (newPassword !== confirmPassword) {
      setPassMsg({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setSavingPass(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassMsg({ type: 'success', text: res.message });
    } catch (err) {
      setPassMsg({ type: 'error', text: err instanceof Error ? err.message : 'Unable to change password.' });
    } finally {
      setSavingPass(false);
    }
  }

  async function handleDeleteAccount() {
    setDeleteError(null);
    if (!deletePassword.trim()) {
      setDeleteError('Enter your password to confirm account deletion.');
      setShowDeleteModal(false);
      return;
    }
    setDeleting(true);
    try {
      await apiFetch('/api/auth/delete-account', {
        method: 'POST',
        body: JSON.stringify({ password: deletePassword }),
      });
      setShowDeleteModal(false);
      await onLogout();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete account.');
      setShowDeleteModal(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <p className="font-script text-2xl text-cranberry">Your account</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">
          Profile &amp; Account Settings
        </h1>
        <p className="mt-1.5 text-sm text-ink-muted">
          Update your name, manage your password, or sign out from this browser session.
        </p>
      </div>

      {/* Profile info */}
      <form onSubmit={handleSaveName} className="stationery-surface rounded-2xl p-6 sm:p-7 space-y-4">
        <h2 className="font-display text-xl font-semibold text-ink pb-3 border-b border-hairline">
          Personal details
        </h2>

        <div>
          <label htmlFor="prof-name" className="block text-xs font-medium text-ink mb-1.5">
            Full name
          </label>
          <input
            id="prof-name"
            type="text"
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
          />
        </div>

        <div>
          <label htmlFor="prof-username" className="block text-xs font-medium text-ink mb-1.5">
            Username
          </label>
          <input
            id="prof-username"
            type="text"
            readOnly
            value={`@${user.username}`}
            className="w-full px-3.5 py-2.5 text-sm bg-beige/40 border border-hairline rounded-lg text-ink-muted"
          />
          {user.createdAt && (
            <p className="mt-1 text-xs text-ink-muted tabular-nums">
              Member since {formatDate(user.createdAt)}
            </p>
          )}
        </div>

        {nameMsg && (
          <p
            role={nameMsg.type === 'error' ? 'alert' : 'status'}
            className={`text-sm px-3.5 py-2.5 rounded-lg border ${
              nameMsg.type === 'success'
                ? 'bg-evergreen-mist border-evergreen/20 text-evergreen'
                : 'bg-cranberry-mist border-cranberry/20 text-cranberry'
            }`}
          >
            {nameMsg.text}
          </p>
        )}

        <button
          type="submit"
          disabled={savingName}
          className="px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
        >
          {savingName ? 'Saving...' : 'Save profile'}
        </button>
      </form>

      {/* Change password */}
      <form onSubmit={handleChangePassword} className="stationery-surface rounded-2xl p-6 sm:p-7 space-y-4">
        <h2 className="font-display text-xl font-semibold text-ink pb-3 border-b border-hairline">
          Change password
        </h2>

        <div>
          <label htmlFor="curr-pass" className="block text-xs font-medium text-ink mb-1.5">
            Current password
          </label>
          <input
            id="curr-pass"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="new-pass" className="block text-xs font-medium text-ink mb-1.5">
              New password
            </label>
            <input
              id="new-pass"
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
            />
          </div>
          <div>
            <label htmlFor="conf-pass" className="block text-xs font-medium text-ink mb-1.5">
              Confirm new password
            </label>
            <input
              id="conf-pass"
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
            />
          </div>
        </div>

        {passMsg && (
          <p
            role={passMsg.type === 'error' ? 'alert' : 'status'}
            className={`text-sm px-3.5 py-2.5 rounded-lg border ${
              passMsg.type === 'success'
                ? 'bg-evergreen-mist border-evergreen/20 text-evergreen'
                : 'bg-cranberry-mist border-cranberry/20 text-cranberry'
            }`}
          >
            {passMsg.text}
          </p>
        )}

        <button
          type="submit"
          disabled={savingPass}
          className="px-5 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
        >
          {savingPass ? 'Updating...' : 'Update password'}
        </button>
      </form>

      {/* Sign out & account deletion */}
      <section className="stationery-surface rounded-2xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-hairline">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">Current session</h2>
            <p className="text-xs text-ink-muted">Sign out safely on shared devices.</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-ink bg-white border border-hairline hover:bg-beige/40 rounded-lg whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-cranberry">Delete account</h3>
          <p className="text-xs text-ink-muted leading-relaxed">
            Permanently removes your account, saved wishlists, and personal sessions. Enter your password to confirm.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Current password"
              className="flex-1 px-3.5 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-cranberry/20"
            />
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-cranberry bg-cranberry-mist hover:bg-cranberry hover:text-white border border-cranberry/25 rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete account</span>
            </button>
          </div>
          {deleteError && (
            <p role="alert" className="text-xs text-cranberry">{deleteError}</p>
          )}
        </div>
      </section>

      <ConfirmModal
        open={showDeleteModal}
        title="Permanently delete your account?"
        description="This action cannot be undone. If you are part of an exchange that has already drawn, organizers may need to run a safe redraw."
        confirmLabel="Delete my account"
        destructive
        busy={deleting}
        onCancel={() => setShowDeleteModal(false)}
        onConfirm={handleDeleteAccount}
      />
    </div>
  );
}
