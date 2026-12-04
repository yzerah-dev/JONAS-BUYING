// Règlements d'une échéance (acompte ou solde) : plusieurs virements possibles, reste à payer
import { useState } from 'react';
import { X } from 'lucide-react';
import { paymentLeft, paymentPaid, useAuth, useStore } from '../data/store';
import type { Proforma } from '../data/types';
import { TODAY, fdate, money } from '../lib/format';
import { toast } from './ui-shared';

export default function PaymentsList({ pf, kind }: { pf: Proforma; kind: 'deposit' | 'balance' }) {
  const { state, dispatch } = useStore();
  const auth = useAuth();
  const cur = pf.currency ?? 'EUR';
  const list = (pf.payments ?? []).filter((x) => x.kind === kind);
  const left = paymentLeft(state, pf, kind);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(TODAY);
  const label = kind === 'deposit' ? 'acompte' : 'solde';
  const can = auth.allowed({ type: 'addPayment', id: pf.id, kind, amount: Math.min(left, 0.01) || 0.01, date: TODAY });
  const save = () => {
    const v = Number(amount.replace(/\s/g, '').replace(',', '.'));
    const a = { type: 'addPayment' as const, id: pf.id, kind, amount: v, date };
    if (!auth.allowed(a)) return toast(v > left + 0.01 ? `Montant supérieur au reste à payer (${money(left, cur)})` : 'Montant ou date invalide');
    dispatch(a);
    setAmount('');
    toast(v >= left - 0.01 ? `${pf.id} : ${label} payé` : `${pf.id} : règlement de ${money(v, cur)} enregistré · reste ${money(left - v, cur)}`);
  };
  if (!list.length && !can) return null;
  return (
    <div className="pays" aria-label={`Règlements ${label}`}>
      {list.map((x) => (
        <div key={x.id} className="pays-row">
          <span>
            {money(x.amount, cur)} · {fdate(x.date)} <span className="muted">({x.by})</span>
          </span>
          {auth.allowed({ type: 'removePayment', id: pf.id, paymentId: x.id }) && (
            <button type="button" className="btn sm ghost" aria-label={`Retirer le règlement du ${fdate(x.date)}`} onClick={() => dispatch({ type: 'removePayment', id: pf.id, paymentId: x.id })}>
              <X size={12} />
            </button>
          )}
        </div>
      ))}
      {list.length > 0 && (
        <div className="xs muted">
          Réglé {money(paymentPaid(pf, kind), cur)}
          {left > 0.01 ? ` · reste ${money(left, cur)}` : ''}
        </div>
      )}
      {can && left > 0.01 && (
        <div className="row pays-add" style={{ gap: 6 }}>
          <input
            className="input sm"
            inputMode="decimal"
            placeholder={`Montant (reste ${money(left, cur)})`}
            aria-label={`Montant du règlement ${label}`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <input className="input sm" type="date" aria-label={`Date du règlement ${label}`} value={date} onChange={(e) => setDate(e.target.value)} />
          <button type="button" className="btn sm" onClick={save} disabled={!amount.trim()}>
            Enregistrer un règlement
          </button>
        </div>
      )}
    </div>
  );
}
