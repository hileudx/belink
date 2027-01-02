// Tombol ganti tema terang/gelap (shadcn Button) untuk app tenant,
// persis seperti sebelumnya. ThemeMenuButton adalah opsi
// Terang/Gelap/Sistem khusus panel keseluruhan — hanya dipakai di
// header panel, bukan di app tenant.

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/lib/theme";
import { cn } from "cn";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

export default function ThemeToggleButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  return (
    <Button
      variant="outline"
      size="icon-lg"
      className="relative"
      aria-label="Ganti tema"
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </Button>
  );
}

const PANEL_THEME_OPTIONS: { value: string; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Terang", icon: Sun },
  { value: "dark", label: "Gelap", icon: Moon },
  { value: "system", label: "Sistem", icon: Monitor },
];

// Khusus panel: tombol ikon membuka menu Terang/Gelap/Sistem.
// Pilihan tersimpan di perangkat pada origin panel saja, jadi tidak
// mengubah tampilan app tenant (domain berbeda).
export function ThemeMenuButton({ className }: { className?: string }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  // Render pertama samakan dengan server agar tidak mismatch hidrasi;
  // pilihan tersimpan baru ditampilkan sesudah mount.
  const mounted = React.useSyncExternalStore(
    () => () => {}, () => true, () => false,
  );
  const choice = mounted && PANEL_THEME_OPTIONS.some((o) => o.value === theme)
    ? theme
    : "system";
  const Icon = choice === "system"
    ? Monitor
    : mounted && resolvedTheme === "dark" ? Moon : Sun;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon-lg"
          className={cn("relative shrink-0", className)}
          aria-label="Mode tampilan panel: terang, gelap, atau sistem"
          title="Mode tampilan panel"
        >
          <Icon className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-48">
        <DropdownMenuLabel>Mode tampilan panel</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={choice} onValueChange={setTheme}>
          {PANEL_THEME_OPTIONS.map((opt) => {
            const OptIcon = opt.icon;
            return (
              <DropdownMenuRadioItem key={opt.value} value={opt.value}>
                <OptIcon className="size-4" />
                {opt.label}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
