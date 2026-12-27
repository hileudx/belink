// Menu bawah (bottom navigation) khusus HP: Dashboard, Pelanggan,
// Tagihan, WA, Lainnya. Menu sisa dibuka sebagai sheet dari bawah.
// Desktop tidak berubah (sidebar tetap), komponen ini md:hidden.
import * as React from "react";
import { Gauge, Users, Receipt, MessageCircle, Menu } from "lucide-react";
import { Link, useLocation } from "@/lib/router";
import { cn } from "cn";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetClose,
} from "@/components/ui/sheet";
import { buildGroups, canUser } from "@/components/layout/app-sidebar";

export default function MobileBottomNav({ user }: any) {
  const pathname = useLocation().pathname || "/";
  const [open, setOpen] = React.useState(false);
  const groups = React.useMemo(() => buildGroups(user), [user]);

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
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-[#eaf6fd]/95 backdrop-blur dark:bg-[#062033]/95 md:hidden"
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
                <div key={g.label} className="mb-4">
                  <p className="mb-1 px-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.label}</p>
                  <div className="grid grid-cols-2 gap-1">
                    {g.items.map((it: any) => {
                      const Icon = it.icon;
                      const active = pathname === it.href.split("?")[0];
                      return (
                        <SheetClose key={it.href + it.label} asChild>
                          <Link
                            to={it.href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium",
                              active ? "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" : "text-foreground",
                            )}
                          >
                            <Icon className="size-5 shrink-0" />
                            <span className="truncate">{it.label}</span>
                          </Link>
                        </SheetClose>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </nav>
  );
}
