import React, { useCallback, useEffect, useState } from 'react';
import { Globe, Monitor, Plus, Trash2, Users } from 'lucide-react';
import { auth } from '../../lib/firebase';

interface AudiencePreset {
  id: string;
  name: string;
  countries: string[];
  regions: string[];
  devices: string[];
  operatingSystems: string[];
  browsers: string[];
  notes: string;
  updatedAt: string;
}

interface AdvertiserCenterAudienceProps {
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const SUPPORTED_COUNTRIES = ['ID', 'SG', 'MY', 'US', 'GB', 'AU', 'JP', 'KR', 'IN', 'PH', 'VN', 'TH'];
const SUPPORTED_DEVICES = ['Mobile', 'Desktop', 'Tablet'];
const SUPPORTED_OS = ['Android', 'iOS', 'Windows', 'macOS', 'Linux'];
const SUPPORTED_BROWSERS = ['Chrome', 'Safari', 'Firefox', 'Edge', 'Opera', 'Samsung Internet'];

export function AdvertiserCenterAudience({ onNotify }: AdvertiserCenterAudienceProps) {
  const [presets, setPresets] = useState<AudiencePreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [countries, setCountries] = useState<string[]>([]);
  const [regionsText, setRegionsText] = useState('');
  const [devices, setDevices] = useState<string[]>([]);
  const [operatingSystems, setOperatingSystems] = useState<string[]>([]);
  const [browsers, setBrowsers] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  const loadPresets = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    setError(null);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/advertiser/audience-presets', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal memuat preset audiens.');
      setPresets(Array.isArray(json?.items) ? json.items : []);
    } catch (err: any) {
      setError(err?.message || 'Gagal memuat preset audiens.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  const toggleItem = (list: string[], value: string, setter: (v: string[]) => void) => {
    if (list.includes(value)) setter(list.filter((x) => x !== value));
    else setter([...list, value]);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    if (name.trim().length < 2) {
      onNotify('error', 'Nama preset audiens minimal 2 karakter.');
      return;
    }
    setSaving(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const regions = regionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const resp = await fetch('/api/advertiser/audience-presets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          countries,
          regions,
          devices,
          operatingSystems,
          browsers,
          notes: notes.trim(),
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal menyimpan preset audiens.');
      setName('');
      setCountries([]);
      setRegionsText('');
      setDevices([]);
      setOperatingSystems([]);
      setBrowsers([]);
      setNotes('');
      onNotify('success', 'Preset target audiens berhasil disimpan ke Neon.');
      await loadPresets();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan preset audiens.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch(`/api/advertiser/audience-presets/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(json?.error || 'Gagal menghapus preset.');
      onNotify('success', 'Preset audiens dihapus.');
      await loadPresets();
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus preset.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
          Target Audiens
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Kelola preset penargetan yang didukung langsung oleh mesin ad-serving Shortlinku: Country, Region, Device, Operating System, dan Browser.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 text-xs"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Users className="w-4 h-4 text-blue-600" />
          <h2>Buat Preset Audiens Baru</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nama Preset *
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Android Mobile Indonesia"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Region / Kota (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={regionsText}
              onChange={(e) => setRegionsText(e.target.value)}
              placeholder="Jakarta, Bandung, Surabaya"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="space-y-2">
          <p className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-slate-400" />
            Country
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SUPPORTED_COUNTRIES.map((c) => {
              const active = countries.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleItem(countries, c, setCountries)}
                  className={`px-3 py-1.5 rounded-md font-mono font-semibold border cursor-pointer transition-colors ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <p className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-slate-400" />
              Device
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SUPPORTED_DEVICES.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleItem(devices, d, setDevices)}
                  className={`px-2.5 py-1.5 rounded-md border cursor-pointer ${
                    devices.includes(d)
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-slate-700 dark:text-slate-300">Operating System</p>
            <div className="flex flex-wrap gap-1.5">
              {SUPPORTED_OS.map((os) => (
                <button
                  key={os}
                  type="button"
                  onClick={() => toggleItem(operatingSystems, os, setOperatingSystems)}
                  className={`px-2.5 py-1.5 rounded-md border cursor-pointer ${
                    operatingSystems.includes(os)
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {os}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-slate-700 dark:text-slate-300">Browser</p>
            <div className="flex flex-wrap gap-1.5">
              {SUPPORTED_BROWSERS.map((br) => (
                <button
                  key={br}
                  type="button"
                  onClick={() => toggleItem(browsers, br, setBrowsers)}
                  className={`px-2.5 py-1.5 rounded-md border cursor-pointer ${
                    browsers.includes(br)
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {br}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Catatan (Opsional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan strategi penargetan..."
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Preset Audiens'}</span>
        </button>
      </form>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white">
          Preset Audiens Tersimpan
        </div>
        {loading ? (
          <div className="p-5 space-y-2">
            <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        ) : presets.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada preset target audiens tersimpan.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {presets.map((p) => (
              <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <p className="font-bold text-slate-900 dark:text-white">{p.name}</p>
                  <p className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                    Country: {p.countries.length ? p.countries.join(', ') : 'Semua'} · Device:{' '}
                    {p.devices.length ? p.devices.join(', ') : 'Semua'} · OS:{' '}
                    {p.operatingSystems.length ? p.operatingSystems.join(', ') : 'Semua'} · Browser:{' '}
                    {p.browsers.length ? p.browsers.join(', ') : 'Semua'}
                  </p>
                  {p.regions.length > 0 && (
                    <p className="text-[11px] text-slate-500">Region: {p.regions.join(', ')}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(p.id)}
                  className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline font-semibold cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
