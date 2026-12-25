from datetime import date, timedelta

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, precision_score, recall_score, roc_auc_score, brier_score_loss

FEATURES = ['quantity', 'supplier_delay_rate', 'workload', 'distance_km', 'promised_days']

def demo_data(n=800, seed=42):
    r = np.random.default_rng(seed)
    df = pd.DataFrame({'order_id': [f'ORD-{i+1000}' for i in range(n)], 'order_date': pd.date_range('2024-01-01', periods=n).strftime('%Y-%m-%d'), 'quantity': r.integers(1, 100, n), 'supplier_delay_rate': r.uniform(.02,.65,n).round(3), 'workload': r.uniform(.1,1,n).round(3), 'distance_km': r.integers(10,1500,n), 'promised_days': r.integers(1,8,n)})
    z = -2.5 + 3*df.supplier_delay_rate + 2*df.workload + .009*df.quantity + .0005*df.distance_km - .35*df.promised_days
    df['delayed'] = (r.random(n) < 1/(1+np.exp(-z))).astype(int)
    return df

def validate(df, training=False):
    required = ['order_id', 'order_date'] + FEATURES + (['delayed'] if training else [])
    missing = set(required)-set(df.columns)
    if missing: raise ValueError('Eksik sütunlar: '+', '.join(sorted(missing)))
    if len(df)==0 or len(df)>50000: raise ValueError('1–50.000 satır gereklidir.')
    df = df.reset_index(drop=True).copy()
    errors = []

    def report(mask, field, reason):
        for index in df.index[mask][:5]:
            errors.append((index + 1, field, reason))

    ids = df.order_id.fillna('').astype(str)
    df['order_id'] = ids
    report(ids.str.strip().eq('') | ids.str.len().gt(100), 'order_id', '1–100 karakter gerekli')
    report(ids.duplicated(), 'order_id', 'tekrarlanan kimlik')
    df['order_date'] = pd.to_datetime(df.order_date.astype(str), errors='coerce', utc=True, format='ISO8601')
    report(df.order_date.isna(), 'order_date', 'geçerli ISO tarihi gerekli')
    for field in FEATURES:
        values = pd.to_numeric(df[field], errors='coerce')
        df[field] = values
        invalid = ~np.isfinite(values) | (values < 0)
        reason = 'sonlu, negatif olmayan sayı gerekli'
        if field in ('supplier_delay_rate', 'workload'):
            invalid |= values > 1
            reason = '0–1 arasında sayı gerekli'
        elif field in ('quantity', 'promised_days'):
            invalid |= values == 0
            reason = 'pozitif sayı gerekli'
        report(invalid, field, reason)
    remaining = df.order_date.map(lambda ts: (date.max - ts.date()).days if pd.notna(ts) else np.nan)
    report(np.floor(df.promised_days) > remaining, 'promised_days', 'teslimat tarihi 9999-12-31 sonrasına geçemez')
    if training:
        df['delayed'] = pd.to_numeric(df.delayed, errors='coerce')
        report(~df.delayed.isin([0, 1]), 'delayed', '0 veya 1 gerekli')
    if errors:
        raise ValueError(' | '.join(f'Kayıt {i}, {field}: {reason}' for i, field, reason in sorted(errors)[:5]))
    return df

def model_diagnostics(train, actual, probabilities):
    # Match the four-decimal scores published for open orders.
    scores = np.array([round(float(value), 4) for value in probabilities])
    late = np.asarray(actual) == 1
    thresholds = []
    for percent in range(5, 101, 5):
        alert = scores >= percent / 100
        thresholds.append({
            'percent': percent,
            'hits': int((alert & late).sum()),
            'false_alarms': int((alert & ~late).sum()),
            'missed': int((~alert & late).sum()),
        })

    bands = []
    for lower in range(0, 100, 20):
        members = scores >= lower / 100
        if lower < 80:
            members &= scores < (lower + 20) / 100
        count = int(members.sum())
        bands.append({
            'lower': lower, 'count': count,
            'predicted': float(scores[members].mean()) if count else None,
            'observed': float(late[members].mean()) if count else None,
        })
    return {
        'thresholds': thresholds,
        'bands': bands,
        'ranges': {field: [float(train[field].min()), float(train[field].max())]
                   for field in FEATURES},
    }


class Engine:
    def __init__(self): self.fit(demo_data(), 'sentetik demo')
    def fit(self, frame, source):
        df = validate(frame, True).sort_values('order_date')
        if len(df)<100: raise ValueError('Eğitim için en az 100 tamamlanmış sipariş gerekli.')
        boundary = df.iloc[int(len(df)*.8)].order_date
        train, test = df[df.order_date<boundary], df[df.order_date>=boundary]
        if len(train)<50 or len(test)<20 or train.delayed.nunique()!=2 or test.delayed.nunique()!=2:
            raise ValueError('Tarih bazlı %80/%20 ayrımında yeterli veri ve her iki sınıf gerekli.')
        model = RandomForestClassifier(n_estimators=160, max_depth=7, min_samples_leaf=8, random_state=42, n_jobs=1)
        model.fit(train[FEATURES], train.delayed)
        p = model.predict_proba(test[FEATURES])[:,1]
        metrics = {'accuracy': accuracy_score(test.delayed,p>=.5), 'precision': precision_score(test.delayed,p>=.5,zero_division=0), 'recall': recall_score(test.delayed,p>=.5,zero_division=0), 'roc_auc': roc_auc_score(test.delayed,p), 'brier': brier_score_loss(test.delayed,p), 'baseline_accuracy': float(max(test.delayed.mean(),1-test.delayed.mean())), 'train_rows':len(train), 'test_rows':len(test), 'source':source, 'threshold':.5, 'importance': dict(zip(FEATURES,model.feature_importances_.tolist()))}
        metrics['diagnostics'] = model_diagnostics(train, test.delayed, p)
        # Publish only after all validation and fitting succeeds; evaluation model remains train-only.
        self.reference = {field: np.sort(train[field].to_numpy()) for field in FEATURES}
        self.model, self.metrics = model, metrics
        self.orders = self.predict(demo_data(40,123).drop(columns='delayed')) if source=='sentetik demo' else []
        return metrics
    def distribution_gaps(self):
        """Maximum absolute gap between empirical CDFs, including tied values."""
        if not self.orders:
            return {}
        gaps = {}
        for field, reference in self.reference.items():
            current = np.sort([row[field] for row in self.orders])
            points = np.union1d(reference, current)
            baseline = np.searchsorted(reference, points, side='right') / len(reference)
            observed = np.searchsorted(current, points, side='right') / len(current)
            gaps[field] = float(np.max(np.abs(baseline - observed)))
        return gaps

    def predict(self, frame):
        df = validate(frame)
        probabilities = self.model.predict_proba(df[FEATURES])[:,1]
        rows=[]
        for (_,row),p in zip(df.iterrows(),probabilities):
            clues=[]
            if row.supplier_delay_rate>=.35: clues.append('Tedarikçinin geçmiş gecikme oranı yüksek.')
            if row.workload>=.75: clues.append('Sipariş anındaki operasyon iş yükü yüksek.')
            if row.promised_days<=2: clues.append('Taahhüt edilen teslim süresi kısa.')
            if row.distance_km>=900: clues.append('Teslimat mesafesi uzun.')
            if not clues: clues=['Bu sipariş için belirlenen eşiklerde belirgin bir operasyon sinyali yok.']
            item={f:float(row[f]) for f in FEATURES}
            item['outside_range'] = [
                field for field, (low, high) in self.metrics['diagnostics']['ranges'].items()
                if not low <= item[field] <= high
            ]
            item.update(order_id=str(row.order_id),order_date=row.order_date.strftime('%Y-%m-%d'),risk=round(float(p),4),level='Yüksek' if p>=.65 else 'Orta' if p>=.35 else 'Düşük',signals=clues)
            item['delivery_date'] = (row.order_date.date() + timedelta(days=int(row.promised_days))).isoformat()
            rows.append(item)
        return sorted(rows,key=lambda x:x['risk'],reverse=True)
