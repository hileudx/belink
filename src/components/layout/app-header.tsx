// Header aplikasi (shadcn Button/Input + SidebarTrigger): pencarian pelanggan
// berfungsi (ke /customers?q=, fokus ⌘K), tema, dan menu pengguna.
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Link, useRouter } from "@/lib/router";
import { cn } from "cn";
import { Ellipsis, Receipt, Search } from "lucide-react";
import ThemeToggleButton from "./theme-toggler";
import UserDropdown from "./user-dropdown";
import { canUser } from "./app-sidebar";

export default function AppHeader({ user, appName, appLogo, loggingOut, onLogout }: any) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [isApplicationMenuOpen, setApplicationMenuOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const router = useRouter();
  const canDashboard = !!user && canUser(user, 'dashboard');
  const canSearch = !!user && canUser(user, 'customers.view');

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  function onSearch(e: any) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/customers?q=${encodeURIComponent(q)}` : "/customers");
  }

  const logoInner = (<>
            {appLogo ? (
              <img src={appLogo} alt={appName} className="h-8 w-auto max-w-[150px] object-contain max-md:rounded-[10px] max-md:bg-white/95 max-md:px-1.5 max-md:py-1 dark:rounded-[10px] dark:bg-white/95 dark:px-1.5 dark:py-1" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground max-md:bg-white/20 max-md:text-white">
                <Receipt className="h-4 w-4" />
              </span>
            )}
            <span className="font-heading text-base font-semibold max-md:text-white">{appName}</span>
  </>);

  return (
    <header className="sticky top-0 z-50 flex w-full shrink-0 max-md:relative max-md:z-0 bg-[linear-gradient(90deg,#e0f2fe,#f2f9fd_55%)] max-md:bg-[linear-gradient(160deg,#0284c7,#0369a1_55%,#075985)] dark:bg-[linear-gradient(90deg,#0c3a57,#071c2c_55%)] dark:max-md:bg-[linear-gradient(160deg,#0369a1,#075985_55%,#0c4a6e)] xl:border-b">
      <div className="flex grow flex-col items-center justify-between xl:flex-row xl:px-6">
        {/* Left side content */}
        <div className="flex w-full items-center justify-between gap-2 border-b px-3 py-3 max-md:border-b-0 max-md:pt-4 max-md:pb-10 sm:gap-4 xl:justify-normal xl:border-b-0 xl:px-0 xl:py-4">
          {/* Di HP navigasi lewat menu bawah + Lainnya, trigger sidebar disembunyikan */}
          <SidebarTrigger
            variant="outline"
            className="size-9 text-muted-foreground max-md:hidden lg:size-11 [&_svg]:size-6"
            aria-label="Buka/tutup sidebar"
          />
          <span aria-hidden="true" className="size-9 md:hidden" />

          {canDashboard ? (
            <Link to="/dashboard" className="flex items-center gap-2 xl:hidden">{logoInner}</Link>
          ) : (
            <span className="flex items-center gap-2 xl:hidden">{logoInner}</span>
          )}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setApplicationMenuOpen(!isApplicationMenuOpen)}
            aria-label="Menu aplikasi"
            className="max-md:hidden xl:hidden"
          >
            <Ellipsis className="size-6" />
          </Button>
          <span aria-hidden="true" className="size-9 md:hidden" />

          {canSearch ? <div className="hidden xl:block">
            <form onSubmit={onSearch}>
              <div className="relative xl:w-[430px]">
                <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e: any) => setQuery(e.target.value)}
                  placeholder="Cari pelanggan…"
                  aria-label="Cari pelanggan"
                  className="rounded-full bg-transparent ps-11 pe-14 shadow-none"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-0.5 rounded-lg border bg-muted px-1.75 py-[4.5px] text-xs tracking-[-0.2px] text-muted-foreground">
                  <span>⌘</span>
                  <span>K</span>
                </span>
              </div>
            </form>
          </div> : null}
        </div>

        {/* Right side content */}
        <div
          className={cn(
            "flex w-full items-center justify-between gap-4 px-5 py-4 shadow-md xl:flex xl:justify-end xl:px-0 xl:shadow-none",
            isApplicationMenuOpen ? "flex" : "hidden",
          )}
        >
          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggleButton />
          </div>
          <UserDropdown user={user} loggingOut={loggingOut} onLogout={onLogout} />
        </div>
      </div>
    </header>
  );
}
