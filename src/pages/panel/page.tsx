import * as React from 'react';
import { toast } from 'sonner';
import {
  Building2, Cpu, Database, Download, HardDrive, KeyRound, Loader2, LogOut,
  MemoryStick, Pencil, Plus, Power, Server, ShieldCheck, TriangleAlert,
  Upload, UserPlus, Users, Wifi,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { rupiah } from '@/lib/client/format';
import { ThemeMenuButton } from '@/components/layout/theme-toggler';

// Panel pengatur keseluruhan Belink: hanya hidup di domain panel
// khusus. Pertama dibuka = buat akun superadmin panel (setup sekali,
// lalu terkunci; tidak ada akun panel di .env). Sesudah login: daftar
// tenant + ringkasan, tambah tenant, edit nama/domain, aktif/nonaktif,
// kelola pengguna tiap tenant (tambah/edit/nonaktifkan/reset
// password, peran + permission seperti menu Pengguna tenant), dan
// impor/ekspor database tiap tenant (pengaman sama seperti menu
// Impor/Ekspor DB tenant: ketik IMPOR + password panel).

type TenantRow = {
  slug: string;
  name: string;
  domains: string[];
  dataDir: string;
  active: boolean;
  dbAda: boolean;
  dbBytes: number;
  waTerhubung: boolean;
  error: string;
  ringkasan: null | {
    users: number; pelanggan: number; pelangganAktif: number; pelangganIsolir: number;
    pelangganOnline: number; router: number; tagihanBelumLunas: number;
    totalBelumLunas: number; voucherAktif: number;
  };
};

type TenantUser = {
  id: number; username: string; name: string; role: string; active: boolean;
  permissions: string[]; permissionsDefault: boolean;
};
type PermDef = { key: string; label: string };

const roleLabel = (role: string) =>
  role === 'super_admin' ? 'Super Admin' : role === 'admin' ? 'Admin' : 'Teknisi';

async function panelFetch(path: string, init: RequestInit = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function fmtSize(bytes: number) {
  if (!bytes) return '-';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-svh bg-[#f8fcfe] dark:bg-background">
      <div className="bg-[linear-gradient(135deg,#0284c7,#0369a1_55%,#075985)] px-4 pt-6 pb-16 text-white sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-white/95 p-1.5">
            <img src="/assets/img/app-logo.svg?v=4" alt="Belink" className="max-h-full w-auto object-contain" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-lg leading-tight font-semibold">Panel Belink</p>
            <p className="text-sm text-sky-100">Pengatur keseluruhan &amp; tenant</p>
          </div>
          <ThemeMenuButton className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-white/30 dark:bg-white/10 dark:text-white dark:hover:bg-white/20" />
        </div>
      </div>
      <main className="mx-auto -mt-10 max-w-5xl px-4 pb-10 sm:px-6">{children}</main>
    </div>
  );
}

function AuthCard({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [usersSlug, setUsersSlug] = React.useState<string | null>(null);
  const [usersData, setUsersData] = React.useState<{
    users: TenantUser[]; permissionDefs: PermDef[];
  } | null>(null);
  const [usersLoading, setUsersLoading] = React.useState(false);
  const [userDialog, setUserDialog] = React.useState<null | {
    mode: 'add' | 'edit' | 'reset'; tenant: TenantRow; user?: TenantUser;
  }>(null);
  const emptyUserForm = {
    name: '', username: '', password: '', role: 'teknisi', active: true,
    useDefault: true, permissions: [] as string[],
  };
  const [userForm, setUserForm] = React.useState(emptyUserForm);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (setup && password !== confirm) { setErr('Konfirmasi password tidak sama.'); return; }
    setBusy(true);
    try {
      const { res, data } = await panelFetch(setup ? '/api/panel/setup' : '/api/panel/login', {
        method: 'POST',
        body: JSON.stringify(setup ? { username, password, confirmPassword: confirm } : { username, password }),
      });
      if (!res.ok || data.success === false) {
        setErr(data.message || 'Gagal. Coba lagi.');
        return;
      }
      toast.success(data.message || 'Berhasil.');
      onDone();
    } catch {
      setErr('Tidak dapat menghubungi server.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-sky-600" />
          {setup ? 'Buat akun superadmin panel' : 'Login panel'}
        </CardTitle>
        {setup ? (
          <p className="text-sm text-muted-foreground">
            Panel ini belum punya akun. Buat akun superadmin panel sekarang —
            setup hanya sekali, sesudah itu terkunci. Akun ini terpisah dari
            akun tenant mana pun.
          </p>
        ) : null}
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="panel-username">Username</Label>
            <Input id="panel-username" autoComplete="username" value={username}
              onChange={(e) => setUsername(e.target.value)} required minLength={3} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="panel-password">Password</Label>
            <Input id="panel-password" type="password"
              autoComplete={setup ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
          </div>
          {setup ? (
            <div className="space-y-1.5">
              <Label htmlFor="panel-confirm">Ulangi password</Label>
              <Input id="panel-confirm" type="password" autoComplete="new-password"
                value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={6} />
            </div>
          ) : null}
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
          <Button type="submit" disabled={busy} className="min-h-11 w-full">
            {busy ? <Loader2 className="animate-spin" /> : null}
            {setup ? 'Buat akun & masuk panel' : 'Masuk panel'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

type ServerResource = {
  cpu: { percent: number | null; cores: number | null; load1: number | null; load5: number | null; load15: number | null } | null;
  ram: { totalBytes: number; usedBytes: number; availableBytes: number; percent: number } | null;
  disk: { totalBytes: number; usedBytes: number; freeBytes: number; percent: number; path: string } | null;
  uptimeSeconds: number | null;
  sampledAt: string;
};

const fmtBytes = (bytes: number) => {
  const gb = bytes / 1024 / 1024 / 1024;
  if (gb >= 1) return `${gb.toFixed(gb >= 100 ? 0 : 1).replace('.', ',')} GB`;
  return `${Math.round(bytes / 1024 / 1024)} MB`;
};
const fmtPercent = (percent: number | null | undefined) =>
  percent === null || percent === undefined ? '—' : `${percent.toFixed(percent % 1 ? 1 : 0).replace('.', ',')}%`;
const fmtLoad = (load: number | null | undefined) =>
  load === null || load === undefined ? '-' : load.toFixed(2).replace('.', ',');
const fmtUptime = (seconds: number | null) => {
  if (seconds === null) return null;
  const hari = Math.floor(seconds / 86400);
  const jam = Math.floor((seconds % 86400) / 3600);
  const menit = Math.floor((seconds % 3600) / 60);
  if (hari) return `${hari} hari ${jam} jam`;
  if (jam) return `${jam} jam ${menit} mnt`;
  return `${menit} mnt`;
};

function ResourceBar({ percent }: { percent: number | null | undefined }) {
  const value = percent === null || percent === undefined ? 0 : Math.min(100, Math.max(0, percent));
  const color = value >= 90 ? 'bg-red-500' : value >= 70 ? 'bg-amber-500' : 'bg-sky-500';
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar"
      aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={percent === null || percent === undefined ? undefined : Math.round(value)}>
      <div className={`h-full rounded-full transition-[width] duration-500 ${color}`}
        style={{ width: `${value}%` }} />
    </div>
  );
}

// Resource server (CPU, RAM, penyimpanan) mesin Belink. Refresh tiap
// 5 detik selama panel terbuka dan tab terlihat; server meng-cache
// bacaan 2 detik, jadi polling ini ringan.
function ResourceCard() {
  const [resource, setResource] = React.useState<ServerResource | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const { res, data } = await panelFetch('/api/panel/resource');
        if (!alive) return;
        if (!res.ok || data.success === false || !data.resource) { setFailed(true); return; }
        setResource(data.resource);
        setFailed(false);
      } catch {
        if (alive) setFailed(true);
      }
    };
    void load();
    const timer = window.setInterval(load, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  const rows = [
    {
      key: 'cpu', label: 'CPU', icon: Cpu, percent: resource?.cpu?.percent,
      detail: resource?.cpu
        ? `${resource.cpu.cores ? `${resource.cpu.cores} core • ` : ''}load ${fmtLoad(resource.cpu.load1)} / ${fmtLoad(resource.cpu.load5)} / ${fmtLoad(resource.cpu.load15)}`
        : 'Tidak terbaca di server ini.',
    },
    {
      key: 'ram', label: 'RAM', icon: MemoryStick, percent: resource?.ram?.percent,
      detail: resource?.ram
        ? `${fmtBytes(resource.ram.usedBytes)} dari ${fmtBytes(resource.ram.totalBytes)} • sisa ${fmtBytes(resource.ram.availableBytes)}`
        : 'Tidak terbaca di server ini.',
    },
    {
      key: 'disk', label: 'Penyimpanan', icon: HardDrive, percent: resource?.disk?.percent,
      detail: resource?.disk
        ? `${fmtBytes(resource.disk.usedBytes)} dari ${fmtBytes(resource.disk.totalBytes)} • sisa ${fmtBytes(resource.disk.freeBytes)}`
        : 'Tidak terbaca di server ini.',
    },
  ];
  const uptime = fmtUptime(resource?.uptimeSeconds ?? null);

  return (
    <Card><CardContent className="space-y-3 py-4">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          <Server className="size-4" /> Resource Server
        </p>
        {uptime ? <p className="text-xs text-muted-foreground">menyala {uptime}</p> : null}
        {failed && resource ? <p className="text-xs text-destructive">gagal refresh, angka terakhir</p> : null}
      </div>
      {!resource && failed ? (
        <p className="text-sm text-muted-foreground">Resource server tidak bisa dibaca. Dicoba lagi otomatis.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {rows.map((row) => (
            <div key={row.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <row.icon className="size-4 text-sky-600" /> {row.label}
                </p>
                <p className="text-lg leading-none font-semibold tabular-nums">
                  {resource ? fmtPercent(row.percent) : '…'}
                </p>
              </div>
              <ResourceBar percent={row.percent} />
              <p className="truncate text-xs text-muted-foreground"
                title={row.key === 'disk' ? resource?.disk?.path : undefined}>
                {resource ? row.detail : 'Memuat…'}
              </p>
            </div>
          ))}
        </div>
      )}
    </CardContent></Card>
  );
}

const emptyForm = { name: '', slug: '', domains: '', adminUsername: 'admin', adminPassword: '' };

export default function PanelPage() {
  const [state, setState] = React.useState<'loading' | 'setup' | 'login' | 'panel' | 'error'>('loading');
  const [err, setErr] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [data, setData] = React.useState<any>(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [form, setForm] = React.useState(emptyForm);
  const [edit, setEdit] = React.useState<TenantRow | null>(null);
  const [editForm, setEditForm] = React.useState({ name: '', domains: '', active: true });
  const [busy, setBusy] = React.useState(false);
  const [usersSlug, setUsersSlug] = React.useState<string | null>(null);
  const [usersData, setUsersData] = React.useState<{
    users: TenantUser[]; permissionDefs: PermDef[];
  } | null>(null);
  const [usersLoading, setUsersLoading] = React.useState(false);
  const [userDialog, setUserDialog] = React.useState<null | {
    mode: 'add' | 'edit' | 'reset'; tenant: TenantRow; user?: TenantUser;
  }>(null);
  const emptyUserForm = {
    name: '', username: '', password: '', role: 'teknisi', active: true,
    useDefault: true, permissions: [] as string[],
  };
  const [userForm, setUserForm] = React.useState(emptyUserForm);
  const [dbSlug, setDbSlug] = React.useState<string | null>(null);
  const [dbFile, setDbFile] = React.useState<File | null>(null);
  const [dbConfirm, setDbConfirm] = React.useState('');
  const [dbPassword, setDbPassword] = React.useState('');
  const [dbDialog, setDbDialog] = React.useState<TenantRow | null>(null);
  const [exportingSlug, setExportingSlug] = React.useState<string | null>(null);
  const [importingSlug, setImportingSlug] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const me = await panelFetch('/api/panel/me');
      if (me.res.status === 404) { setState('error'); setErr('Panel tidak aktif di domain ini.'); return; }
      if (!me.data.setupDone) { setState('setup'); return; }
      if (!me.data.user) { setState('login'); return; }
      setUsername(me.data.user.username);
      const t = await panelFetch('/api/panel/tenants');
      if (t.res.status === 401) { setState('login'); return; }
      if (!t.res.ok || t.data.success === false) {
        setState('error'); setErr(t.data.message || 'Gagal memuat daftar tenant.'); return;
      }
      setData(t.data);
      setState('panel');
    } catch {
      setState('error'); setErr('Tidak dapat menghubungi server.');
    }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  async function logout() {
    await panelFetch('/api/panel/logout', { method: 'POST', body: '{}' }).catch(() => null);
    setData(null);
    setState('login');
  }

  async function addTenant(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { res, data: d } = await panelFetch('/api/panel/tenants', {
        method: 'POST', body: JSON.stringify(form),
      });
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal membuat tenant.'); return; }
      toast.success(d.message);
      setAddOpen(false);
      setForm(emptyForm);
      await load();
    } finally { setBusy(false); }
  }

  function openEdit(t: TenantRow) {
    setEdit(t);
    setEditForm({ name: t.name, domains: t.domains.join(', '), active: t.active });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    setBusy(true);
    try {
      const { res, data: d } = await panelFetch(`/api/panel/tenants/${edit.slug}`, {
        method: 'PATCH', body: JSON.stringify(editForm),
      });
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal menyimpan tenant.'); return; }
      toast.success(d.message);
      setEdit(null);
      await load();
    } finally { setBusy(false); }
  }

  async function toggleActive(t: TenantRow) {
    const next = !t.active;
    if (!next && !window.confirm(`Nonaktifkan tenant ${t.name}? Domainnya tidak bisa dibuka dan background-nya berhenti. Datanya tetap utuh.`)) return;
    setBusy(true);
    try {
      const { res, data: d } = await panelFetch(`/api/panel/tenants/${t.slug}`, {
        method: 'PATCH', body: JSON.stringify({ active: next }),
      });
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal mengubah tenant.'); return; }
      toast.success(d.message);
      await load();
    } finally { setBusy(false); }
  }

  async function loadUsers(slug: string) {
    setUsersLoading(true);
    try {
      const { res, data: d } = await panelFetch(`/api/panel/tenants/${slug}/users`);
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal memuat pengguna tenant.'); return; }
      setUsersData({ users: d.users || [], permissionDefs: d.permissionDefs || [] });
    } finally { setUsersLoading(false); }
  }

  async function toggleUsers(t: TenantRow) {
    if (usersSlug === t.slug) { setUsersSlug(null); setUsersData(null); return; }
    setDbSlug(null);
    setUsersSlug(t.slug);
    setUsersData(null);
    await loadUsers(t.slug);
  }

  function toggleDb(t: TenantRow) {
    if (dbSlug === t.slug) { setDbSlug(null); return; }
    setUsersSlug(null);
    setUsersData(null);
    setDbFile(null);
    setDbConfirm('');
    setDbPassword('');
    setDbSlug(t.slug);
  }

  async function exportDb(t: TenantRow) {
    setExportingSlug(t.slug);
    try {
      const res = await fetch(`/api/panel/tenants/${t.slug}/database/export`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error(d.message || 'Ekspor database tenant gagal.');
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1]
        || `belink-${t.slug}.sqlite`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`Database tenant ${t.name} berhasil diekspor. Simpan file ini di tempat aman.`);
    } catch {
      toast.error('Ekspor database tenant gagal.');
    } finally {
      setExportingSlug(null);
    }
  }

  async function importDb() {
    if (!dbDialog || !dbFile) return;
    const t = dbDialog;
    setImportingSlug(t.slug);
    try {
      const form = new FormData();
      form.set('file', dbFile);
      form.set('confirm', dbConfirm.trim());
      form.set('password', dbPassword);
      const res = await fetch(`/api/panel/tenants/${t.slug}/database/import`, {
        method: 'POST', credentials: 'same-origin', body: form,
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) {
        toast.error(d.message || 'Impor database tenant gagal.', { duration: 10000 });
        return;
      }
      toast.success(d.message || 'Database tenant berhasil diimpor.', { duration: 12000 });
      setDbDialog(null);
      setDbFile(null);
      setDbConfirm('');
      setDbPassword('');
      await load();
    } catch {
      toast.error('Impor database tenant gagal.');
    } finally {
      setImportingSlug(null);
    }
  }

  function openAddUser(t: TenantRow) {
    setUserForm(emptyUserForm);
    setUserDialog({ mode: 'add', tenant: t });
  }

  function openEditUser(t: TenantRow, u: TenantUser) {
    setUserForm({
      name: u.name, username: u.username, password: '', role: u.role,
      active: u.active, useDefault: u.permissionsDefault, permissions: u.permissions,
    });
    setUserDialog({ mode: 'edit', tenant: t, user: u });
  }

  function openResetUser(t: TenantRow, u: TenantUser) {
    setUserForm({ ...emptyUserForm, name: u.name, username: u.username, role: u.role, active: u.active });
    setUserDialog({ mode: 'reset', tenant: t, user: u });
  }

  async function saveUser(e: React.FormEvent) {
    e.preventDefault();
    if (!userDialog) return;
    const { mode, tenant, user } = userDialog;
    setBusy(true);
    try {
      const body = mode === 'reset'
        ? { password: userForm.password }
        : {
            name: userForm.name, username: userForm.username, role: userForm.role,
            active: userForm.active,
            permissions: userForm.useDefault ? null : userForm.permissions,
            ...(mode === 'add' ? { password: userForm.password } : {}),
          };
      const { res, data: d } = await panelFetch(
        mode === 'add'
          ? `/api/panel/tenants/${tenant.slug}/users`
          : `/api/panel/tenants/${tenant.slug}/users/${user!.id}`,
        { method: mode === 'add' ? 'POST' : 'PATCH', body: JSON.stringify(body) },
      );
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal menyimpan pengguna.'); return; }
      toast.success(mode === 'reset'
        ? `Password ${user!.username} direset. Sesi pengguna itu dicabut.`
        : d.message);
      setUserDialog(null);
      await loadUsers(tenant.slug);
      await load();
    } finally { setBusy(false); }
  }

  async function toggleUserActive(t: TenantRow, u: TenantUser) {
    const next = !u.active;
    if (!next && !window.confirm(
      `Nonaktifkan pengguna ${u.username} di tenant ${t.name}? Ia tidak bisa login dan sesinya langsung mati.`,
    )) return;
    setBusy(true);
    try {
      const { res, data: d } = await panelFetch(`/api/panel/tenants/${t.slug}/users/${u.id}`, {
        method: 'PATCH', body: JSON.stringify({ active: next }),
      });
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal mengubah pengguna.'); return; }
      toast.success(d.message);
      await loadUsers(t.slug);
    } finally { setBusy(false); }
  }

  if (state === 'loading') {
    return <Shell><Card><CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
      <Loader2 className="animate-spin" /> Memuat panel…
    </CardContent></Card></Shell>;
  }
  if (state === 'error') {
    return <Shell><Card className="mx-auto max-w-md"><CardContent className="space-y-3 py-8 text-center">
      <p className="text-sm text-destructive">{err}</p>
      <Button variant="outline" onClick={() => { setState('loading'); void load(); }}>Coba lagi</Button>
    </CardContent></Card></Shell>;
  }
  if (state === 'setup' || state === 'login') {
    return <Shell><AuthCard setup={state === 'setup'} onDone={() => { setState('loading'); void load(); }} /></Shell>;
  }

  const total = data?.total || {};
  const tenants: TenantRow[] = data?.tenants || [];

  return (
    <Shell>
      <div className="space-y-4">
        <Card>
          <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Halo, {username}</p>
              <p className="truncate text-sm text-muted-foreground">Domain panel: {data?.panelDomain || '-'}</p>
            </div>
            <div className="flex gap-2">
              <Button onClick={() => setAddOpen(true)} className="min-h-11 flex-1 sm:flex-none">
                <Plus /> Tambah Tenant
              </Button>
              <Button variant="outline" onClick={logout} className="min-h-11">
                <LogOut /> Keluar
              </Button>
            </div>
          </CardContent>
        </Card>

        <ResourceCard />

        <Card><CardContent className="py-4">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Tenant</p>
          <p className="mt-1 text-lg font-semibold break-words">
            {total.tenantAktif ?? 0} aktif / {total.tenant ?? 0}
          </p>
        </CardContent></Card>

        <div className="space-y-3">
          {tenants.map((t) => (
            <Card key={t.slug}>
              <CardContent className="space-y-3 py-4">
                <div className="flex flex-wrap items-start gap-2">
                  <Building2 className="mt-0.5 size-5 shrink-0 text-sky-600" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold break-words">{t.name} <span className="font-normal text-muted-foreground">({t.slug})</span></p>
                    <p className="text-sm break-words text-muted-foreground">{t.domains.join(', ')}</p>
                  </div>
                  {t.active
                    ? <Badge variant="light" color="success">Aktif</Badge>
                    : <Badge variant="light" color="error">Nonaktif</Badge>}
                  {t.waTerhubung ? <Badge variant="light" color="success"><Wifi /> WA terhubung</Badge> : null}
                </div>

                {t.error ? (
                  <p className="text-sm text-destructive">Database tenant bermasalah: {t.error}</p>
                ) : !t.dbAda ? (
                  <p className="text-sm text-muted-foreground">Database belum ada di folder data tenant.</p>
                ) : t.ringkasan ? (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                    <span><Users className="mr-1 inline size-4" />{t.ringkasan.pelanggan} pelanggan</span>
                    <span>{t.ringkasan.pelangganAktif} aktif • {t.ringkasan.pelangganIsolir} isolir</span>
                    <span>{t.ringkasan.pelangganOnline} online</span>
                    <span>{t.ringkasan.router} router • {t.ringkasan.users} user</span>
                    <span>{t.ringkasan.tagihanBelumLunas} belum lunas</span>
                    <span>{rupiah(t.ringkasan.totalBelumLunas)}</span>
                    <span>{t.ringkasan.voucherAktif} voucher aktif</span>
                    <span>DB {fmtSize(t.dbBytes)}</span>
                  </div>
                ) : null}
                <p className="truncate text-xs text-muted-foreground" title={t.dataDir}>{t.dataDir}</p>

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="min-h-11" onClick={() => openEdit(t)}>
                    <Pencil /> Edit
                  </Button>
                  <Button variant="outline" className="min-h-11" onClick={() => toggleUsers(t)}>
                    <Users /> Pengguna
                  </Button>
                  <Button variant="outline" className="min-h-11" onClick={() => toggleDb(t)}>
                    <Database /> Database
                  </Button>
                  <Button variant={t.active ? 'destructive' : 'default'} className="min-h-11"
                    disabled={busy} onClick={() => toggleActive(t)}>
                    <Power /> {t.active ? 'Nonaktifkan' : 'Aktifkan'}
                  </Button>
                </div>

                {usersSlug === t.slug ? (
                  <div className="space-y-3 border-t pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="flex-1 font-semibold">
                        Pengguna {t.name}
                        {usersData ? <span className="font-normal text-muted-foreground"> ({usersData.users.length})</span> : null}
                      </p>
                      <Button className="min-h-11" onClick={() => openAddUser(t)}>
                        <UserPlus /> Tambah Pengguna
                      </Button>
                    </div>
                    {usersLoading || !usersData ? (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="animate-spin" /> Memuat pengguna…
                      </p>
                    ) : usersData.users.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Belum ada pengguna di tenant ini.</p>
                    ) : (
                      <div className="space-y-2">
                        {usersData.users.map((u) => (
                          <div key={u.id} className="rounded-2xl border p-3">
                            <div className="flex flex-wrap items-start gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold break-words">{u.name}</p>
                                <p className="font-mono text-[13px] break-words text-muted-foreground">{u.username}</p>
                              </div>
                              <Badge variant={u.role === 'super_admin' ? 'default' : 'outline'}>{roleLabel(u.role)}</Badge>
                              {u.active
                                ? <Badge variant="light" color="success">Aktif</Badge>
                                : <Badge variant="light" color="error">Nonaktif</Badge>}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Button variant="outline" className="min-h-11" onClick={() => openEditUser(t, u)}>
                                <Pencil /> Edit
                              </Button>
                              <Button variant="outline" className="min-h-11" onClick={() => openResetUser(t, u)}>
                                <KeyRound /> Reset Password
                              </Button>
                              <Button variant={u.active ? 'destructive' : 'default'} className="min-h-11"
                                disabled={busy} onClick={() => toggleUserActive(t, u)}>
                                <Power /> {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}

                {dbSlug === t.slug ? (
                  <div className="space-y-4 border-t pt-3">
                    <p className="font-semibold">
                      Database {t.name}
                      <span className="font-normal text-muted-foreground">
                        {' '}({t.dbAda ? `SQLite lokal, ${fmtSize(t.dbBytes)}` : 'belum ada'})
                      </span>
                    </p>
                    <div className="space-y-2">
                      <Button variant="outline" className="min-h-11 w-full sm:w-auto"
                        disabled={!t.dbAda || exportingSlug === t.slug} onClick={() => exportDb(t)}>
                        {exportingSlug === t.slug ? <Loader2 className="animate-spin" /> : <Download />}
                        {' '}Ekspor DB Tenant (.sqlite)
                      </Button>
                      <p className="flex gap-1.5 text-sm text-muted-foreground">
                        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                        <span>
                          File ekspor berisi seluruh data tenant ini termasuk hash password
                          pengguna dan password router terenkripsi. Simpan di tempat aman.
                          Secret registry tidak ikut terunduh.
                        </span>
                      </p>
                    </div>
                    <div className="space-y-3 border-t pt-3">
                      <p className="flex gap-1.5 text-sm text-destructive">
                        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                        <span>
                          Impor mengganti seluruh data tenant ini dengan isi file.
                          Database lama dibackup otomatis di folder tenant ini dan
                          dipulihkan bila impor gagal. Pengguna tenant ini mungkin
                          harus login ulang; sesi panel tidak terpengaruh.
                        </span>
                      </p>
                      <div className="space-y-1.5">
                        <Label htmlFor={`db-file-${t.slug}`}>
                          File database (.sqlite, maks {Math.round((data?.dbImportMaxBytes || 64 * 1024 * 1024) / 1024 / 1024)} MB)
                        </Label>
                        <Input id={`db-file-${t.slug}`} type="file" accept=".sqlite,.db" className="min-h-11"
                          onChange={(e) => setDbFile(e.target.files?.[0] || null)} />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor={`db-confirm-${t.slug}`}>Ketik IMPOR untuk konfirmasi</Label>
                          <Input id={`db-confirm-${t.slug}`} value={dbConfirm} placeholder="IMPOR"
                            className="min-h-11" autoComplete="off"
                            onChange={(e) => setDbConfirm(e.target.value)} />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`db-password-${t.slug}`}>Password akun panel Anda</Label>
                          <Input id={`db-password-${t.slug}`} type="password" value={dbPassword}
                            className="min-h-11" autoComplete="current-password"
                            onChange={(e) => setDbPassword(e.target.value)} />
                        </div>
                      </div>
                      <Button variant="destructive" className="min-h-11 w-full sm:w-auto"
                        disabled={!dbFile || dbConfirm.trim() !== 'IMPOR' || !dbPassword || importingSlug === t.slug}
                        onClick={() => setDbDialog(t)}>
                        <Upload /> Impor DB ke Tenant Ini
                      </Button>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
          {tenants.length === 0 ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">
              Belum ada tenant. Tambah tenant pertama dari tombol di atas.
            </CardContent></Card>
          ) : null}
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Tenant</DialogTitle>
            <DialogDescription>
              Folder data, secret, database, dan akun super_admin tenant pertama
              dibuatkan. Domain tenant harus diarahkan ke server ini.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={addTenant} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="tenant-name">Nama tenant</Label>
              <Input id="tenant-name" value={form.name} required
                onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Mis. RJ Net" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tenant-slug">Slug</Label>
              <Input id="tenant-slug" value={form.slug} required pattern="[a-z0-9][a-z0-9-]*"
                onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} placeholder="rj" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tenant-domains">Domain tenant</Label>
              <Input id="tenant-domains" value={form.domains} required
                onChange={(e) => setForm({ ...form, domains: e.target.value })} placeholder="rj.example.com" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="tenant-admin-user">Username admin tenant</Label>
                <Input id="tenant-admin-user" value={form.adminUsername} required minLength={3}
                  onChange={(e) => setForm({ ...form, adminUsername: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tenant-admin-pass">Password admin tenant</Label>
                <Input id="tenant-admin-pass" type="password" autoComplete="new-password"
                  value={form.adminPassword} required minLength={6}
                  onChange={(e) => setForm({ ...form, adminPassword: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Batal</Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Plus />} Buat Tenant
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!edit} onOpenChange={(open) => { if (!open) setEdit(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Tenant {edit?.slug}</DialogTitle>
            <DialogDescription>Slug dan folder data tidak diubah dari panel.</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Nama tenant</Label>
              <Input id="edit-name" value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-domains">Domain tenant</Label>
              <Input id="edit-domains" value={editForm.domains} required
                onChange={(e) => setEditForm({ ...editForm, domains: e.target.value })} />
              <p className="text-xs text-muted-foreground">Lebih dari satu domain pisahkan dengan koma.</p>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="edit-active" aria-label="Tenant aktif" checked={editForm.active}
                onCheckedChange={(v) => setEditForm({ ...editForm, active: v })} />
              <Label htmlFor="edit-active">Tenant aktif</Label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEdit(null)}>Batal</Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : null} Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!userDialog} onOpenChange={(open) => { if (!open) setUserDialog(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {userDialog?.mode === 'add'
                ? `Tambah Pengguna — ${userDialog.tenant.name}`
                : userDialog?.mode === 'reset'
                  ? `Reset Password ${userDialog.user?.username}`
                  : `Edit Pengguna — ${userDialog?.tenant.name}`}
            </DialogTitle>
            <DialogDescription>
              {userDialog?.mode === 'reset'
                ? 'Password baru berlaku langsung dan sesi pengguna itu dicabut.'
                : 'Peran dan permission sama seperti menu Pengguna di tenant itu.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveUser} className="space-y-4">
            {userDialog?.mode === 'reset' ? (
              <div className="space-y-1.5">
                <Label htmlFor="user-reset-pass">Password baru (minimal 6 karakter)</Label>
                <Input id="user-reset-pass" type="password" autoComplete="new-password"
                  value={userForm.password} required minLength={6}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="user-name">Nama</Label>
                    <Input id="user-name" value={userForm.name} required
                      onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="user-username">Username</Label>
                    <Input id="user-username" value={userForm.username} required minLength={3}
                      onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} />
                  </div>
                  {userDialog?.mode === 'add' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="user-pass">Password (minimal 6 karakter)</Label>
                      <Input id="user-pass" type="password" autoComplete="new-password"
                        value={userForm.password} required minLength={6}
                        onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    <Label>Role</Label>
                    <Select value={userForm.role}
                      onValueChange={(v) => setUserForm({ ...userForm, role: v })}>
                      <SelectTrigger aria-label="Role pengguna"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="super_admin">Super Admin</SelectItem>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="teknisi">Teknisi</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch id="user-active" aria-label="Pengguna aktif" checked={userForm.active}
                    onCheckedChange={(v) => setUserForm({ ...userForm, active: v })} />
                  <Label htmlFor="user-active">Pengguna aktif</Label>
                </div>
                <div className="space-y-3">
                  <Label>Permission</Label>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" checked={userForm.useDefault}
                      onChange={(e) => setUserForm({ ...userForm, useDefault: e.target.checked })}
                      className="h-4 w-4 accent-primary" />
                    <span>Gunakan permission default sesuai role</span>
                  </label>
                  <fieldset disabled={userForm.useDefault}
                    className="grid max-h-[40vh] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {(usersData?.permissionDefs || []).map((d) => (
                      <label key={d.key}
                        className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
                        <input type="checkbox" checked={userForm.permissions.includes(d.key)}
                          onChange={(e) => setUserForm({
                            ...userForm,
                            permissions: e.target.checked
                              ? [...new Set([...userForm.permissions, d.key])]
                              : userForm.permissions.filter((x) => x !== d.key),
                          })}
                          className="h-4 w-4 accent-primary" />
                        <span>{d.label}</span>
                      </label>
                    ))}
                  </fieldset>
                </div>
              </>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setUserDialog(null)}>Batal</Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                {userDialog?.mode === 'add' ? 'Tambah Pengguna'
                  : userDialog?.mode === 'reset' ? 'Reset Password' : 'Simpan'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!dbDialog} onOpenChange={(open) => { if (!open) setDbDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ganti database tenant {dbDialog?.name} sekarang?</DialogTitle>
            <DialogDescription>
              Database tenant {dbDialog?.name} ({dbDialog?.slug}) diganti dengan{' '}
              {dbFile?.name || 'file impor'} ({fmtSize(dbFile?.size || 0)}). Database
              lama dibackup otomatis ke folder backups/ tenant itu dan dipulihkan
              bila impor gagal. Database tenant lain tidak tersentuh. Pengguna
              tenant itu mungkin harus login ulang.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={!!importingSlug}
              onClick={() => setDbDialog(null)}>Batal</Button>
            <Button type="button" variant="destructive" disabled={!!importingSlug}
              onClick={() => void importDb()}>
              {importingSlug ? <Loader2 className="animate-spin" /> : null}
              Ya, ganti database tenant ini
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  );
}
