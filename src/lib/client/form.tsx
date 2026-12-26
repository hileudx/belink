import * as React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

// Lapisan TanStack Form bersama: pesan validasi Bahasa Indonesia dan
// penampil error per field yang konsisten di semua form utama.

export const wajib = (label: string) => ({ value }: { value: string }) =>
  !String(value ?? '').trim() ? `${label} wajib diisi` : undefined;

export const minKarakter = (label: string, min: number) => ({ value }: { value: string }) =>
  String(value ?? '').length < min ? `${label} minimal ${min} karakter` : undefined;

export const nomorWa = ({ value }: { value: string }) => {
  const v = String(value ?? '').trim();
  if (!v) return undefined;
  return /^[+\d][\d\s-]{7,17}$/.test(v) ? undefined : 'Nomor WhatsApp tidak valid';
};

export const angkaRentang = (label: string, min: number, maks: number) => ({ value }: { value: string }) => {
  const v = String(value ?? '').trim();
  if (!v) return `${label} wajib diisi`;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= maks ? undefined : `${label} harus antara ${min}–${maks}`;
};

export const urlOpsional = (label: string) => ({ value }: { value: string }) => {
  const v = String(value ?? '').trim();
  if (!v) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:' ? undefined : `${label} harus diawali http:// atau https://`;
  } catch {
    return `${label} tidak valid`;
  }
};

export function FieldError({ field }: { field: any }) {
  const errors: unknown[] = field.state.meta.errors || [];
  const show = field.state.meta.isTouched || field.form.state.submissionAttempts > 0;
  if (!show || errors.length === 0) return null;
  return (
    <p className="text-xs text-destructive" role="alert">
      {[...new Set(errors.map((e) => (typeof e === 'string' ? e : (e as any)?.message || String(e))))].join(', ')}
    </p>
  );
}

// Field teks standar: Label + Input + error, terhubung ke TanStack Form.
export function TextField({ form, name, id, label, validators, className, ...inputProps }: any) {
  return (
    <form.Field name={name} validators={validators}>
      {(field: any) => (
        <div className={`space-y-1.5 ${className || ''}`}>
          <Label htmlFor={id}>{label}</Label>
          <Input
            id={id}
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => field.handleChange(e.target.value)}
            aria-invalid={field.state.meta.errors.length > 0 && (field.state.meta.isTouched || field.form.state.submissionAttempts > 0)}
            {...inputProps}
          />
          <FieldError field={field} />
        </div>
      )}
    </form.Field>
  );
}


export const koordinatOpsional = ({ value }: { value: string }) => {
  const v = String(value ?? '').trim();
  if (!v) return undefined;
  const m = v.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return 'Koordinat harus format lat, lng';
  const lat = Number(m[1]), lng = Number(m[2]);
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 ? undefined : 'Koordinat di luar rentang lat/lng';
};

export const csvWajib = ({ value }: { value: string }) => {
  const lines = String(value ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return 'Data CSV wajib diisi';
  if (lines.length < 2) return 'Data CSV harus berisi header dan minimal satu baris pelanggan';
  return undefined;
};

export function TextareaField({ form, name, id, label, hint, validators, className, ...textareaProps }: any) {
  return (
    <form.Field name={name} validators={validators}>
      {(field: any) => (
        <div className={`space-y-1.5 ${className || ''}`}>
          {label ? <Label htmlFor={id}>{label}</Label> : null}
          <Textarea id={id} value={field.state.value} onBlur={field.handleBlur}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => field.handleChange(e.target.value)}
            aria-invalid={field.state.meta.errors.length > 0 && (field.state.meta.isTouched || field.form.state.submissionAttempts > 0)}
            {...textareaProps} />
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
          <FieldError field={field} />
        </div>
      )}
    </form.Field>
  );
}
