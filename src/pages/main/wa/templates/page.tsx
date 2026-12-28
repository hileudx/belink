import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import WaTemplatesForm from './WaTemplatesForm';
export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['wa-templates'], '/api/wa/templates/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  const cfg=d?{tpl_tagihan:d.cfg?.wa_tpl_tagihan||'',tpl_kwitansi:d.cfg?.wa_tpl_kwitansi||'',tpl_aktivasi:d.cfg?.wa_tpl_aktivasi||'',salam:d.cfg?.wa_salam_list||''}:null;
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Template Pesan WA</h1><p className="text-sm text-muted-foreground">Placeholder: {"{nama}"}, {"{periode}"}, {"{nominal}"}, {"{nomor}"}, {"{jatuh_tempo}"}, {"{tanggal_lunas}"}, {"{admin}"}, {"{ppp}"}.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!cfg?<p className="text-sm text-muted-foreground">Memuat…</p>:<WaTemplatesForm cfg={cfg}/>}</div>);
}
