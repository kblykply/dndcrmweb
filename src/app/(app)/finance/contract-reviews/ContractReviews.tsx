'use client';

import { useEffect, useState } from 'react';
import { getUser } from '@/lib/auth';
import { authedFetch } from '@/lib/authedFetch';
import { useTrackingAccess } from '../payment-tracking/_components/TrackingShell';
import styles from './contract-reviews.module.css';

const url = '/portal-contract-reviews';
const labels: Record<string, string> = {
  PENDING_ACCOUNTING: 'Muhasebe onayı bekleniyor',
  READY_FOR_LOGO: 'Logo kaydı bekleniyor',
  LOGO_ENTERED: 'Logo’ya girildi',
  ACCOUNTING_RETURNED: 'Muhasebe iade etti',
  SUBMITTED: 'Onaya gönderildi',
  DIRECTOR_APPROVED: 'Hasan Bey onayladı',
  ACCOUNTING_APPROVED: 'Muhasebe onayladı',
};
type Review = {
  id: string; projectName: string; unitId: string; customerName: string; submittedByName: string;
  netPriceMinor: number; currency: string; status: string;
  events: {action: string; actorName: string; note: string | null; createdAt: string}[];
};

export default function ContractReviews() {
  const access = useTrackingAccess();
  const [items, setItems] = useState<Review[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('pending');
  const [error, setError] = useState('');
  const [connectionError, setConnectionError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const canDecide = access === 'allowed' && getUser()?.role === 'ACCOUNTING';
  useEffect(() => {
    if (access !== 'allowed') return;
    const controller = new AbortController();
    async function load() {
      try {
        const result = await authedFetch(url, {signal: controller.signal});
        if (!controller.signal.aborted) {setItems(result.items);setConnectionError(false);}
      } catch {
        if (!controller.signal.aborted) {setItems(null);setConnectionError(true);}
      }
    }
    void load();
    const timer = setInterval(load, 15000);
    return () => {controller.abort();clearInterval(timer);};
  }, [access, version]);

  async function decide(review: Review, action: 'approve' | 'return' | 'logo') {
    if (busy || !canDecide) return;
    setBusy(review.id);
    setError('');
    try {
      await authedFetch(`${url}/${review.id}/decision`, {
        method: 'POST', body: JSON.stringify({action, note: drafts[review.id]?.trim() || undefined}),
      });
      const status = action === 'approve' ? 'READY_FOR_LOGO' : action === 'return' ? 'ACCOUNTING_RETURNED' : 'LOGO_ENTERED';
      setItems(previous => previous?.map(item => item.id === review.id ? {...item, status} : item) ?? null);
      setDrafts(previous => ({...previous, [review.id]: ''}));
    } catch (err) {
      setError((err as {status?: number}).status === 409 ? 'Sözleşmenin durumu değişti.' : 'Karar kaydedilemedi.');
    } finally {
      setVersion(value => value + 1);
      setBusy(null);
    }
  }

  async function download(review: Review) {
    setError('');
    try {
      const blob = await authedFetch(`${url}/${review.id}/document`, {}, 'blob');
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `sozlesme-${review.id}.docx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {setError('Sözleşme indirilemedi.');}
  }

  const visible = items?.filter(item => filter === 'all' || (filter === 'pending' && item.status === 'PENDING_ACCOUNTING') || (filter === 'logo' && item.status === 'READY_FOR_LOGO'));
  return <section className={styles.page}>
    <h1>Sözleşme Onayları</h1>
    {access === 'checking' && <p role="status">Yetkiler kontrol ediliyor…</p>}
    {(access === 'denied' || access === 'login') && <p role="alert">Sözleşme kuyruğunu görmek için muhasebe veya admin hesabıyla giriş yapın.</p>}
    {access === 'allowed' && <>
      <label className={styles.filter}>Durum <select value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="pending">Muhasebe onayı bekleyenler</option>
        <option value="logo">Logo kaydı bekleyenler</option>
        <option value="all">Tümü ve işlem geçmişi</option>
      </select></label>
      {error && <p role="alert">{error}</p>}
      {items === null && <p role={connectionError?'alert':'status'}>{connectionError
        ? 'Portal sözleşme bağlantısı şu anda kullanılamıyor.'
        : 'Sözleşme kuyruğuna bağlanılıyor…'} <button onClick={() => setVersion(value => value + 1)}>Yenile</button></p>}
      {visible?.length === 0 && <p>Bu durumda sözleşme bulunmuyor.</p>}
      {visible?.map(review => <article key={review.id} className={styles.review}>
        <h2>{review.projectName} · {review.unitId}</h2>
        <p>{review.customerName} · {review.submittedByName} · {new Intl.NumberFormat('tr-TR', {style: 'currency', currency: review.currency}).format(review.netPriceMinor / 100)}</p>
        <p><strong>{labels[review.status] ?? review.status}</strong></p>
        <button onClick={() => download(review)}>Sözleşmeyi indir</button>
        <details><summary>İşlem geçmişi</summary><ul>{review.events.map((event, index) => <li key={index}>
          {labels[event.action] ?? event.action} · {event.actorName} · <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString('tr-TR', {timeZone: 'Asia/Famagusta'})}</time>
          {event.note && <p>{event.note}</p>}
        </li>)}</ul></details>
        {canDecide && ['PENDING_ACCOUNTING', 'READY_FOR_LOGO'].includes(review.status) && <div className={styles.controls}>
          <label>{review.status === 'READY_FOR_LOGO' ? 'Logo fiş numarası veya not (isteğe bağlı)' : 'Muhasebe notu'}
            <input maxLength={1000} value={drafts[review.id] ?? ''} onChange={event => setDrafts({...drafts, [review.id]: event.target.value})}/>
          </label>
          {review.status === 'PENDING_ACCOUNTING' ? <div className={styles.buttons}>
            <button disabled={busy !== null} onClick={() => decide(review, 'approve')}>Muhasebe onayı ver</button>
            <button disabled={busy !== null || !drafts[review.id]?.trim()} onClick={() => decide(review, 'return')}>İade et</button>
          </div> : <button disabled={busy !== null} onClick={() => decide(review, 'logo')}>Logo’ya girdim</button>}
        </div>}
      </article>)}
    </>}
  </section>;
}
