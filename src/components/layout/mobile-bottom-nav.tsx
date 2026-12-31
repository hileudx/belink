// Menu bawah (bottom navigation) khusus HP: Dashboard, Pelanggan,
// Tagihan, WA, Lainnya. Menu sisa dibuka sebagai sheet dari bawah.
// Desktop tidak berubah (sidebar tetap), komponen ini md:hidden.
import * as React from "react";
import { Gauge, Users, Receipt, MessageCircle, Menu, ChevronRight, LogOut, Download } from "lucide-react";
import { Link, useLocation } from "@/lib/router";
import { cn } from "cn";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetClose,
} from "@/components/ui/sheet";
import { buildGroups, canUser } from "@/components/layout/app-sidebar";
import ThemeToggleButton from "@/components/layout/theme-toggler";

export default function MobileBottomNav({ user, loggingOut, onLogout }: any) {
  const pathname = useLocation().pathname || "/";
  const [open, setOpen] = React.useState(false);
  // Tombol Install PWA: muncul hanya bila browser menawarkan install
  // (beforeinstallprompt) dan Belink belum terpasang sebagai aplikasi.
  const [installPrompt, setInstallPrompt] = React.useState<any>(null);
  React.useEffect(() => {
    const onPrompt = (e: any) => { e.preventDefault(); setInstallPrompt(e); };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  const installApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") setInstallPrompt(null);
  };
  const groups = React.useMemo(() => buildGroups(user), [user]);
  const canProfile = user?.role === "super_admin" || (user?.permissions || []).includes("profile.view");
  const initials = (user?.name || user?.username || "?")
    .split(" ").map((x: string) => x[0]).slice(0, 2).join("").toUpperCase();
  const roleLabel = String(user?.role || "").replace("_", " ");

  const items: any[] = [];
  if (canUser(user, "dashboard")) items.push({
    href: "/dashboard", label: "Dashboard", icon: Gauge, active: pathname === "/dashboard",
  });
  if (canUser(user, "customers.view")) items.push({
    href: "/customers", label: "Pelanggan", icon: Users,
    active: pathname.startsWith("/customers"),
  });
  if (canUser(user, "invoices.view")) items.push({
    href: "/invoices", label: "Tagihan", icon: Receipt,
    active: pathname.startsWith("/invoices"),
  });
  if (canUser(user, "wa.logs") || canUser(user, "wa.settings") || canUser(user, "wa.connect") || canUser(user, "wa.templates")) items.push({
    href: "/wa", label: "WA", icon: MessageCircle,
    active: pathname.startsWith("/wa"),
  });

  // "Lainnya" aktif bila halaman sekarang bukan salah satu menu utama.
  const lainnyaActive = !items.some((it) => it.active);

  const itemClass = (active: boolean) => cn(
    "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium",
    active ? "text-sky-700 dark:text-sky-300" : "text-muted-foreground",
  );

  return (
    <nav
      aria-label="Menu utama"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-white/95 backdrop-blur dark:bg-[#062033]/95 md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="flex">
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <Link key={it.href} to={it.href} aria-current={it.active ? "page" : undefined} className={itemClass(it.active)}>
              <span className={cn("flex items-center justify-center rounded-full px-4 py-0.5", it.active && "bg-[linear-gradient(135deg,#38bdf8,#0284c7)] text-white")}>
                <Icon className="size-5" />
              </span>
              <span>{it.label}</span>
            </Link>
          );
        })}
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger className={itemClass(lainnyaActive)} aria-label="Menu lainnya">
            <span className={cn("flex items-center justify-center rounded-full px-4 py-0.5", lainnyaActive && "bg-[linear-gradient(135deg,#38bdf8,#0284c7)] text-white")}>
              <Menu className="size-5" />
            </span>
            <span>Lainnya</span>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[80dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]">
            <SheetHeader>
              <SheetTitle>Menu Lainnya</SheetTitle>
            </SheetHeader>
            <div className="px-4 pb-6">
              {groups.map((g: any) => (
                <div key={g.label} className="mb-5">
                  <p className="mb-2 px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.label}</p>
                  {/* Grid ikon 4 kolom seperti aplikasi native: ikon garis
                      biru langit di ubin membulat, label di bawahnya. */}
                  <div className="grid grid-cols-4 gap-x-2 gap-y-4">
                    {g.items.map((it: any) => {
                      const Icon = it.icon;
                      const active = pathname === it.href.split("?")[0];
                      return (
                        <SheetClose key={it.href + it.label} asChild>
                          <Link
                            to={it.href}
                            aria-current={active ? "page" : undefined}
                            className="flex flex-col items-center gap-1.5 text-center"
                          >
                            <span
                              className={cn(
                                "flex size-14 items-center justify-center rounded-2xl border",
                                active
                                  ? "border-transparent bg-[linear-gradient(135deg,#38bdf8,#0284c7)] text-white shadow-sm shadow-sky-500/30"
                                  : "border-sky-100 bg-sky-50 text-sky-600 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
                              )}
                            >
                              <Icon className="size-6" strokeWidth={1.8} />
                            </span>
                            <span
                              className={cn(
                                "line-clamp-2 min-h-8 text-[11px] leading-tight font-medium",
                                active ? "text-sky-700 dark:text-sky-300" : "text-foreground",
                              )}
                            >
                              {it.label}
                            </span>
                          </Link>
                        </SheetClose>
                      );
                    })}
                  </div>
                </div>
              ))}
              {installPrompt ? (
                <button
                  type="button"
                  onClick={installApp}
                  className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(135deg,#38bdf8,#0284c7)] px-4 py-3 text-sm font-semibold text-white"
                >
                  <Download className="size-5" />
                  Install Belink di HP
                </button>
              ) : null}
              {/* Profil + Keluar di HP tinggal di paling bawah; header bersih tanpa titik tiga */}
              <div className="mt-2 border-t pt-4">
                {canProfile ? (
                  <SheetClose asChild>
                    <Link to="/profile" className="flex items-center gap-3 rounded-2xl bg-sky-50 px-4 py-3 dark:bg-sky-500/15">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-foreground">{initials}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{user?.name}</span>
                        <span className="block truncate text-xs capitalize text-muted-foreground">@{user?.username} • {roleLabel}</span>
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
                    </Link>
                  </SheetClose>
                ) : (
                  <div className="flex items-center gap-3 rounded-2xl bg-sky-50 px-4 py-3 dark:bg-sky-500/15">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-foreground">{initials}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{user?.name}</span>
                      <span className="block truncate text-xs capitalize text-muted-foreground">@{user?.username} • {roleLabel}</span>
                    </span>
                  </div>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={loggingOut}
                    onClick={() => onLogout?.()}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-600 disabled:opacity-50 dark:bg-red-500/15 dark:text-red-400"
                  >
                    <LogOut className="size-5" />
                    {loggingOut ? "Keluar…" : "Keluar"}
                  </button>
                  <ThemeToggleButton />
                </div>
              </div>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </nav>
  );
}
