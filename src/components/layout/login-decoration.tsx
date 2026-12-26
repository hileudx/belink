// Dekorasi background login: pola grid murni CSS menyatu di atas gradasi
// biru brand, memudar di tengah supaya kartu tetap fokus. Tanpa file gambar.
const gridStyle = {
  backgroundImage:
    "linear-gradient(to right, rgb(255 255 255 / 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.08) 1px, transparent 1px)",
  backgroundSize: "54px 54px",
  maskImage:
    "radial-gradient(ellipse 90% 90% at 100% 0%, black 0%, transparent 88%)",
  WebkitMaskImage:
    "radial-gradient(ellipse 90% 90% at 100% 0%, black 0%, transparent 88%)",
} as const;

export default function LoginDecoration() {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0" style={gridStyle} />
    </>
  );
}
