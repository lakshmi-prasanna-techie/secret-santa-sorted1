import { useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Pencil, Trash2, ExternalLink, Lock, Check, X } from 'lucide-react';
import { apiFetch } from '../api.ts';
import type { ExchangeOverviewResponse, WishlistItem } from '../types.ts';

interface WishlistPageProps {
  overview: ExchangeOverviewResponse;
  items: WishlistItem[];
  onRefresh: () => Promise<void>;
}

export function WishlistPage({ overview, items, onRefresh }: WishlistPageProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [link, setLink] = useState('');
  const [priceHint, setPriceHint] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editLink, setEditLink] = useState('');
  const [editPriceHint, setEditPriceHint] = useState('');

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await apiFetch(`/api/exchanges/${overview.exchange.id}/wishlists`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          link: link.trim() || null,
          priceHint,
        }),
      });
      setTitle('');
      setDescription('');
      setLink('');
      setPriceHint('');
      setSuccess('Saved to your private wishlist.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add gift idea.');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(item: WishlistItem) {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDescription(item.description);
    setEditLink(item.link ?? '');
    setEditPriceHint(item.priceHint);
    setError(null);
    setSuccess(null);
  }

  async function saveEdit(itemId: string) {
    setError(null);
    setSaving(true);
    try {
      await apiFetch(`/api/exchanges/${overview.exchange.id}/wishlists/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle,
          description: editDescription,
          link: editLink.trim() || null,
          priceHint: editPriceHint,
        }),
      });
      setEditingId(null);
      setSuccess('Wishlist item updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update item.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(itemId: string) {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/exchanges/${overview.exchange.id}/wishlists/${itemId}`, {
        method: 'DELETE',
      });
      setSuccess('Item removed from your wishlist.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove item.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-script text-2xl text-gold">A little wish goes a long way</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-ink">My Wishlist</h1>
        <p className="mt-1.5 text-sm text-ink-muted flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-evergreen shrink-0" />
          <span>Only you and your Secret Santa can see your wishes.</span>
        </p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-cranberry bg-cranberry-mist border border-cranberry/20 rounded-xl px-4 py-3">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="text-sm text-evergreen bg-evergreen-mist border border-evergreen/20 rounded-xl px-4 py-3">
          {success}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleAdd}
          className="lg:col-span-5 stationery-surface rounded-2xl p-6 space-y-4"
        >
          <h2 className="font-display text-xl font-semibold text-ink">Add a gift idea</h2>

          <div>
            <label htmlFor="wish-title" className="block text-xs font-medium text-ink mb-1">
              Gift idea
            </label>
            <input
              id="wish-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Linen-bound recipe notebook"
              className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/50 focus:outline-none focus:ring-2 focus:ring-evergreen/20"
            />
          </div>

          <div>
            <label htmlFor="wish-desc" className="block text-xs font-medium text-ink mb-1">
              Notes, size, or colour <span className="text-ink-muted font-normal">(optional)</span>
            </label>
            <textarea
              id="wish-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Helpful preferences for your Secret Santa..."
              className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/50 focus:outline-none focus:ring-2 focus:ring-evergreen/20 resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="wish-price" className="block text-xs font-medium text-ink mb-1">
                Price hint <span className="text-ink-muted font-normal">(optional)</span>
              </label>
              <input
                id="wish-price"
                type="text"
                value={priceHint}
                onChange={(e) => setPriceHint(e.target.value)}
                placeholder="e.g. $30"
                className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-hairline rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-evergreen/20"
              />
            </div>

            <div>
              <label htmlFor="wish-link" className="block text-xs font-medium text-ink mb-1">
                Product link <span className="text-ink-muted font-normal">(optional)</span>
              </label>
              <input
                id="wish-link"
                type="url"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-evergreen/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save gift idea'}</span>
          </button>
        </form>

        <div className="lg:col-span-7 stationery-surface rounded-2xl p-6">
          <div className="flex items-center justify-between pb-4 border-b border-hairline">
            <h2 className="font-display text-xl font-semibold text-ink">Your saved wishes</h2>
            <span className="text-xs tabular-nums text-ink-muted">
              {items.length} {items.length === 1 ? 'item' : 'items'}
            </span>
          </div>

          {items.length === 0 ? (
            <div className="py-12 text-center">
              <p className="font-display text-lg font-medium text-ink">No gift ideas yet</p>
              <p className="mt-1 text-xs text-ink-muted max-w-xs mx-auto leading-relaxed">
                Share two or three thoughtful ideas within the budget so your Secret Santa knows where to start.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-hairline">
              {items.map((item) => (
                <li key={item.id} className="py-4">
                  {editingId === item.id ? (
                    <div className="space-y-3">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
                      />
                      <textarea
                        rows={2}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20 resize-none"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={editPriceHint}
                          onChange={(e) => setEditPriceHint(e.target.value)}
                          placeholder="Price hint"
                          className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
                        />
                        <input
                          type="url"
                          value={editLink}
                          onChange={(e) => setEditLink(e.target.value)}
                          placeholder="https://..."
                          className="w-full px-3 py-2 text-sm bg-white border border-hairline rounded-lg focus:outline-none focus:ring-2 focus:ring-evergreen/20"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => saveEdit(item.id)}
                          disabled={saving}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-md whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink border border-hairline rounded-md whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <h3 className="font-sans text-sm font-semibold text-ink">{item.title}</h3>
                          {item.priceHint && (
                            <span className="text-xs tabular-nums text-gold font-medium">
                              {item.priceHint}
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <p className="mt-1 text-xs text-ink-muted leading-relaxed">{item.description}</p>
                        )}
                        {item.link && (
                          <a
                            href={item.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-evergreen hover:underline"
                          >
                            <span>View link</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="p-2 text-ink-muted hover:text-evergreen rounded-md hover:bg-beige/40 transition-colors"
                          aria-label={`Edit ${item.title}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          className="p-2 text-ink-muted hover:text-cranberry rounded-md hover:bg-cranberry-mist transition-colors"
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
