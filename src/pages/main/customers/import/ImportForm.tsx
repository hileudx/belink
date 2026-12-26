import * as React from 'react';
import { toast } from 'sonner';
import { Download, Loader2, Upload } from 'lucide-react';
import { useForm, useStore } from '@tanstack/react-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { apiPost } from '@/components/shared/ui';
import { TextareaField, csvWajib } from '@/lib/client/form';
import { queryClient } from '@/lib/client/query';
export default function ImportForm() {
  const [result, setResult] = React.useState<any>(null);
  const template = 'nama,whatsapp,alamat,pppoe_username,router,paket,status\nBudi Santoso,081234567890,Jl. Mawar No.1,budi01,Router Utama,Paket 10 Mbps,aktif';
  const form = useForm({ defaultValues: { csv: '' },
    onSubmit: async ({ value }) => {
      const { ok, data } = await apiPost('/api/customers/import', { csv_data: value.csv });
      if (!ok || data.success === false) { toast.error(data.message || 'Impor gagal'); return; }
      setResult(data); toast.success(data.message);
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    } });
  const busy = useStore(form.store, (s) => s.isSubmitting);
  return (<div className="space-y-4 max-w-3xl"><Card>
    <CardHeader><CardTitle>Data CSV</CardTitle><CardDescription>Router &amp; paket dicocokkan berdasarkan nama (huruf besar/kecil diabaikan). PPPoE duplikat dilewati.</CardDescription></CardHeader>
    <CardContent><form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }} className="space-y-4" noValidate>
      <TextareaField form={form} name="csv" id="impor-csv" label="Isi CSV" rows={10} placeholder={template} validators={{ onChange: csvWajib, onSubmit: csvWajib }} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Upload className="h-4 w-4" />}Impor</Button>
        <Button type="button" variant="outline" onClick={() => { const blob = new Blob(['\uFEFF' + template], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'template-impor-pelanggan.csv'; a.click(); }}><Download className="h-4 w-4" />Unduh Template CSV</Button>
      </div></form></CardContent></Card>
    {result ? <Alert variant={result.errors?.length ? 'destructive' : 'default'}><AlertTitle>{result.message}</AlertTitle><AlertDescription>{result.errors?.length ? <ul className="mt-2 list-disc pl-5">{result.errors.map((e: string, i: number) => <li key={i}>{e}</li>)}</ul> : 'Semua baris berhasil diimpor.'}</AlertDescription></Alert> : null}
  </div>);
}
