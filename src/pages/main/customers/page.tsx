import { useApiQuery, useMe } from '@/lib/client/query';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import SortableHeader from '@/components/shared/SortableHeader';
import * as React from 'react';
import { Link } from '@/lib/router';
import { useSearchParams } from '@/lib/router';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/client/format';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import CustomerActions from './CustomerActions';
import Pagination from '@/components/shared/Pagination';
import CategoryTabs from '@/components/shared/CategoryTabs';
import CustomerNameLink from '@/components/shared/CustomerNameLink';
import { DensityToggle, STICKY_ACTION_CELL, STICKY_ACTION_HEAD, densityTableClass, useTableDensity } from '@/components/shared/TableDensity';
import { Button } from '@/components/ui/button';
import { Download } from 'lucide-react';
import { useDebouncedSearch } from '@/lib/client/useDebouncedSearch';
function Inner(){
  const [sp, setSp] = useSearchParams(); const status=sp?.get('status')||'', koneksi=sp?.get('koneksi')||''; const kata=sp?.get('q')||'';
  const sort=sp?.get('sort')||'', dir=sp?.get('dir')==='desc'?'desc':'asc';
  const [density,setDensity]=useTableDensity();
  const search = useDebouncedSearch(kata, (value) => {
    const next = new URLSearchParams(sp?.toString() || '');
    if (value) next.set('q', value); else next.delete('q');
    next.delete('page');
    setSp(next);
  });
  const { data: me } = useMe();
  const canView = !!me && ((me.permissions||[]).includes('customers.view') || me.user?.role==='super_admin');
  const qs=new URLSearchParams(); if(status)qs.set('status',status); if(koneksi)qs.set('koneksi',koneksi); if(kata)qs.set('q',kata); const pg=sp?.get('page'); if(pg)qs.set('page',pg); if(sort){qs.set('sort',sort);qs.set('dir',dir);}
  const { data, error: qErr } = useApiQuery(['customers',status,koneksi,kata,pg||'',sort,dir], '/api/customers?'+qs.toString());
  const err = qErr ? qErr.message : '';
  const rows=data?.rows||[], total=data?.total||0, page=data?.page||1, perPage=data?.perPage||25;
  // TanStack Table: sorting + pagination server-side (manual), filter/tab
  // tetap lewat URL seperti sebelumnya. Klik header mengubah ?sort=&dir=.
  const sortHref=(col:string)=>{ const q2=new URLSearchParams(); if(status)q2.set('status',status); if(koneksi)q2.set('koneksi',koneksi); if(kata)q2.set('q',kata); q2.set('sort',col); q2.set('dir',sort===col&&dir==='asc'?'desc':'asc'); return '/customers?'+q2.toString(); };
  const sorting: SortingState = sort ? [{ id: sort, desc: dir==='desc' }] : [];
  const columns = React.useMemo<ColumnDef<any>[]>(()=>[
    { id:'nama', accessorKey:'nama_pelanggan', header:()=><SortableHeader label="Pelanggan" href={sortHref('nama')} dir={sort==='nama'?dir:null}/>,
      cell:({row}:any)=>{ const r=row.original; return (<div className="max-w-[220px] whitespace-normal break-words"><CustomerNameLink id={r.id} name={r.nama_pelanggan}/><div className="text-xs text-muted-foreground">{r.alamat||'-'}</div></div>); } },
    { id:'pppoe', accessorKey:'pppoe_username', header:()=><SortableHeader label="PPPoE / Paket" href={sortHref('pppoe')} dir={sort==='pppoe'?dir:null}/>,
      cell:({row}:any)=>{ const r=row.original; return (<><div className="font-mono text-xs">{r.pppoe_username||'-'}</div><div className="text-xs">{r.package_name||'-'}{r.package_price?` • ${rupiah(r.package_price)}`:''}</div></>); } },
    { id:'router', accessorKey:'router_name', header:()=><SortableHeader label="Router" href={sortHref('router')} dir={sort==='router'?dir:null}/>,
      cell:({row}:any)=>row.original.router_name||'-' },
    { id:'wa', accessorKey:'whatsapp', header:()=><SortableHeader label="WA" href={sortHref('wa')} dir={sort==='wa'?dir:null}/>,
      cell:({row}:any)=>row.original.whatsapp||'-' },
    { id:'status', accessorKey:'status', header:()=><SortableHeader label="Status" href={sortHref('status')} dir={sort==='status'?dir:null}/>,
      cell:({row}:any)=>{ const r=row.original; return (<div className="flex flex-wrap gap-1">{r.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}{Number(r.sync_pending||0)>0?<Badge variant="outline" title="Sinkronisasi MikroTik pending/gagal — lihat menu Cron">Sinkron pending</Badge>:null}</div>); } },
    { id:'koneksi', accessorKey:'status_koneksi', header:()=><SortableHeader label="Koneksi" href={sortHref('koneksi')} dir={sort==='koneksi'?dir:null}/>,
      cell:({row}:any)=>{ const r=row.original; return (<>{r.status_koneksi==='online'?<Badge variant="secondary">Online</Badge>:<Badge variant="outline">Offline</Badge>}{r.ip?<div className="text-xs text-muted-foreground">{r.ip}</div>:null}</>); } },
    { id:'aksi', enableSorting:false, header:()=>'Aksi', cell:({row}:any)=><CustomerActions row={row.original}/> },
  ],[status,koneksi,kata,sort,dir]);
  const table = useReactTable({ data: rows, columns, state:{ sorting }, manualSorting:true, manualPagination:true, pageCount: Math.max(1,Math.ceil(total/perPage)), getCoreRowModel: getCoreRowModel(), getRowId:(r:any)=>String(r.id) });
  const filterLabel=[status?`Status: ${status}`:'',koneksi?`Koneksi: ${koneksi}`:'',kata?`Cari: "${kata}"`:''].filter(Boolean).join(' • ');
  const title=status==='isolir'?'Pelanggan Isolir':status==='aktif'?'Pelanggan Aktif':'Semua Pelanggan';
  // Tab kategori sinkron dengan query `status` yang sama dengan sidebar;
  // pencarian (q) & filter koneksi dipertahankan, halaman direset ke pertama.
  const tabHref=(st:string)=>{ const qs=new URLSearchParams(); if(st)qs.set('status',st); if(koneksi)qs.set('koneksi',koneksi); if(kata)qs.set('q',kata); const t=qs.toString(); return '/customers'+(t?'?'+t:''); };
  const tabs=[{label:'Semua',href:tabHref(''),active:!status},{label:'Aktif',href:tabHref('aktif'),active:status==='aktif'},{label:'Isolir',href:tabHref('isolir'),active:status==='isolir'}];
  return (<div className="stagger space-y-6"><div>
    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">{title}</h1>
    <p className="text-sm text-muted-foreground">{filterLabel||'Semua pelanggan'} — {total} data</p>
    <div className="mt-4"><CategoryTabs label="Kategori pelanggan" items={tabs}/></div>
    <form method="get" action="/customers" onSubmit={(e)=>{e.preventDefault();search.flush();}} className="mt-4 flex w-full max-w-md flex-wrap gap-2">
      {status?<input type="hidden" name="status" value={status}/>:null}{koneksi?<input type="hidden" name="koneksi" value={koneksi}/>:null}
      <Input type="search" name="q" value={search.input} onChange={(e:any)=>search.onChange(e.target.value)} placeholder="Cari nama, username PPPoE, WA, alamat…" aria-label="Cari pelanggan" className="min-w-0 flex-1"/>
      <button type="submit" className="inline-flex min-h-11 shrink-0 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:min-h-0">Cari</button>
      {kata?<Link onClick={search.cancel} to={status||koneksi?`/customers?${new URLSearchParams({...(status?{status}:{}),...(koneksi?{koneksi}:{})}).toString()}`:'/customers'} className="inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm sm:min-h-0">Hapus</Link>:null}
      {canView?<Button type="button" variant="outline" asChild title="Unduh CSV semua pelanggan sesuai kategori/filter/pencarian aktif"><a href={'/api/customers/export'+(()=>{ const qs=new URLSearchParams(); if(status)qs.set('status',status); if(koneksi)qs.set('koneksi',koneksi); if(kata)qs.set('q',kata); const t=qs.toString(); return t?'?'+t:''; })()} download><Download className="h-4 w-4"/>Ekspor CSV</a></Button>:null}
    </form></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2"><CardTitle>Daftar Pelanggan</CardTitle><DensityToggle density={density} onChange={setDensity}/></CardHeader><CardContent>
    {!data&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">{kata?`Tidak ada pelanggan yang cocok dengan "${kata}".`:'Belum ada pelanggan.'}</div>:(
      <>{/* Desktop (>=md): tabel, kolom Aksi sticky kanan */}
      <div className="hidden overflow-x-auto md:block"><Table className={densityTableClass(density)}><TableHeader>{table.getHeaderGroups().map(hg=>(<TableRow key={hg.id}>{hg.headers.map(h=>(<TableHead key={h.id} className={h.column.id==='aksi'?STICKY_ACTION_HEAD:undefined} aria-sort={h.column.getIsSorted()==='asc'?'ascending':h.column.getIsSorted()==='desc'?'descending':undefined}>{flexRender(h.column.columnDef.header,h.getContext())}</TableHead>))}</TableRow>))}</TableHeader>
      <TableBody>{table.getRowModel().rows.map(row=>(<TableRow key={row.id}>{row.getVisibleCells().map(cell=>(<TableCell key={cell.id} className={cell.column.id==='aksi'?STICKY_ACTION_CELL:undefined}>{flexRender(cell.column.columnDef.cell,cell.getContext())}</TableCell>))}</TableRow>))}</TableBody></Table></div>
      {/* Mobile (<md): kartu per baris, tanpa geser horizontal */}
      <div className="space-y-3 md:hidden">{rows.map((r:any)=>(
        <div key={r.id} className="rounded-3xl border border-sky-100 bg-white/80 p-4 shadow-[0_2px_10px_rgba(2,132,199,0.06)] dark:border-sky-900/50 dark:bg-white/5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><CustomerNameLink id={r.id} name={r.nama_pelanggan} className="break-words"/><div className="text-xs text-muted-foreground">{r.alamat||'-'}</div></div>
            <div className="flex shrink-0 flex-col items-end gap-1">{r.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}{Number(r.sync_pending||0)>0?<Badge variant="outline">Sinkron pending</Badge>:null}{r.status_koneksi==='online'?<Badge variant="secondary">Online</Badge>:<Badge variant="outline">Offline</Badge>}</div>
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <div><dt className="text-muted-foreground">Paket</dt><dd className="font-medium">{r.package_name||'-'}{r.package_price?` • ${rupiah(r.package_price)}`:''}</dd></div>
            <div><dt className="text-muted-foreground">PPPoE</dt><dd className="font-mono">{r.pppoe_username||'-'}</dd></div>
            <div><dt className="text-muted-foreground">Router</dt><dd>{r.router_name||'-'}</dd></div>
            <div><dt className="text-muted-foreground">WA</dt><dd>{r.whatsapp||'-'}</dd></div>
            {r.ip?<div><dt className="text-muted-foreground">IP</dt><dd>{r.ip}</dd></div>:null}
          </dl>
          <div className="mt-3">
            <a href={'/customers/detail?id='+r.id} className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Detail Pelanggan</a>
          </div>
        </div>))}</div></>)}
    <Pagination basePath="/customers" params={{...(status?{status}:{}),...(koneksi?{koneksi}:{}),...(kata?{q:kata}:{}),...(sort?{sort,dir}:{})}} page={page} perPage={perPage} total={total}/>
  </CardContent></Card></div>);
}
export default function CustomersPage(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
